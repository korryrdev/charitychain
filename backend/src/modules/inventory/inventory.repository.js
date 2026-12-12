import { prisma } from '@charitychain/database';
import { EXPIRY_WINDOW_DAYS, LOW_STOCK_UNITS } from './inventory.thresholds.js';
const include = { item: { include: { category: true } }, location: true };
const itemInclude = {
  category: { select: { id: true, code: true, name: true, active: true } },
  _count: { select: { batches: true } }
};
const categoryInclude = { _count: { select: { items: true } } };
export function createInventoryRepository(database = prisma) { return {
  createCategory(data) { return database.inventoryCategory.upsert({ where: { code: data.code }, update: { name: data.name, description: data.description, active: true }, create: data, include: categoryInclude }); },
  listCategories() { return database.inventoryCategory.findMany({ orderBy: { code: 'asc' }, include: categoryInclude }); },
  findCategory(id) { return database.inventoryCategory.findUnique({ where: { id }, include: categoryInclude }); },
  updateCategory(id, data) { return database.inventoryCategory.update({ where: { id }, data, include: categoryInclude }); },
  deleteCategory(id) { return database.inventoryCategory.delete({ where: { id } }); },
  listItems() { return database.inventoryItem.findMany({ orderBy: [{ name: 'asc' }, { unit: 'asc' }], include: itemInclude }); },
  findItem(id) { return database.inventoryItem.findUnique({ where: { id }, include: itemInclude }); },
  createItem(data) { return database.inventoryItem.create({ data, include: itemInclude }); },
  updateItem(id, data) { return database.inventoryItem.update({ where: { id }, data, include: itemInclude }); },
  deleteItem(id) { return database.inventoryItem.delete({ where: { id } }); },
  listActiveItemsForDonors() { return database.inventoryItem.findMany({ where: { active: true, category: { active: true } }, select: { id: true, name: true, unit: true }, orderBy: [{ name: 'asc' }] }); },
  createLocation(data) { return database.inventoryLocation.upsert({ where: { code: data.code }, update: { name: data.name, active: true }, create: data }); },
  listLocations() { return database.inventoryLocation.findMany({ orderBy: { code: 'asc' }, include: { _count: { select: { batches: true } } } }); },
  findLocation(id) { return database.inventoryLocation.findUnique({ where: { id } }); },
  findPhysicalDonation(id) { return database.physicalDonation.findUnique({ where: { id }, include: { lines: true } }); },
  findBatch(id) { return database.inventoryBatch.findUnique({ where: { id }, include: { ...include, movements: { orderBy: { createdAt: 'desc' }, take: 50 } } }); },
  findBatchBySource(sourcePhysicalDonationLineId) { return database.inventoryBatch.findUnique({ where: { sourcePhysicalDonationLineId }, include }); },
  async list({ categoryId, locationId, status, search, expiring, lowStock, page, pageSize }) { const now = new Date(); const conditions = [ ...(locationId ? [{ locationId }] : []), ...(status ? [{ status }] : []), ...(categoryId ? [{ item: { categoryId } }] : []), ...(search ? [{ OR: [{ item: { name: { contains: search, mode: 'insensitive' } } }, { batchNumber: { contains: search, mode: 'insensitive' } }] }] : []), ...(expiring ? [{ status: { in: ['AVAILABLE', 'RESERVED'] }, expiresAt: { gt: now, lte: new Date(now.getTime() + EXPIRY_WINDOW_DAYS * 86_400_000) } }] : []), ...(lowStock ? [{ status: 'AVAILABLE', availableQuantity: { lte: LOW_STOCK_UNITS } }] : []) ]; const where = conditions.length ? { AND: conditions } : {}; const [items,total] = await database.$transaction([database.inventoryBatch.findMany({ where, include, orderBy: [{ expiresAt: 'asc' }, { receivedAt: 'asc' }], skip: (page-1)*pageSize, take: pageSize }), database.inventoryBatch.count({ where })]); return { items,total,page,pageSize }; },
  // Receiving never creates or edits catalog items: stock is always booked against an item an administrator already approved.
  async findCatalogItem(itemName, unit) { const items = await database.inventoryItem.findMany({ where: { normalizedName: itemName.trim().toLowerCase(), active: true, category: { active: true } }, select: { id: true, unit: true } }); return items.find((item) => item.unit.trim().toLowerCase() === unit.trim().toLowerCase()) ?? items[0] ?? null; },
  acceptConfirmedGoodsLine(lineId, quantity) { return database.physicalDonationLine.update({ where: { id: lineId }, data: { acceptedQuantity: quantity, inspectionStatus: 'ACCEPTED' } }); },
  markDonationAccepted(donationId) { return database.physicalDonation.updateMany({ where: { id: donationId, status: 'CONFIRMED', kind: 'GOODS' }, data: { status: 'ACCEPTED', inspectedAt: new Date() } }); },
  async receiveLine({ line, locationId, itemId, batchNumber, expiresAt }, actorUserId) {
    return database.$transaction(async (transaction) => {
      const batch = await transaction.inventoryBatch.create({
        data: {
          itemId,
          locationId,
          sourcePhysicalDonationLineId: line.id,
          batchNumber,
          receivedQuantity: line.acceptedQuantity,
          availableQuantity: line.acceptedQuantity,
          expiresAt
        },
        include
      });
      const movement = await transaction.stockMovement.create({
        data: {
          batchId: batch.id,
          type: 'RECEIPT',
          quantity: line.acceptedQuantity,
          availableAfter: line.acceptedQuantity,
          reservedAfter: 0,
          referenceType: 'PHYSICAL_DONATION_LINE',
          referenceId: line.id,
          actorUserId
        }
      });
      if (typeof transaction.outboxEvent?.upsert === 'function') {
        await transaction.outboxEvent.upsert({
          where: { idempotencyKey: `inventory-batch-received-${batch.id}` },
          update: {},
          create: {
            eventName: 'inventory.batch_received',
            aggregateType: 'INVENTORY_BATCH',
            aggregateId: batch.id,
            idempotencyKey: `inventory-batch-received-${batch.id}`,
            payload: {
              movementId: movement.id,
              batchId: batch.id,
              batchNumber: batch.batchNumber,
              itemId: batch.itemId,
              itemName: batch.item?.name ?? line.itemName ?? 'Goods',
              unit: batch.item?.unit ?? line.unit ?? 'unit',
              categoryName: batch.item?.category?.name ?? null,
              physicalDonationLineId: line.id,
              receivedQuantity: line.acceptedQuantity,
              availableAfter: batch.availableQuantity,
              reservedAfter: batch.reservedQuantity,
              issuedAfter: batch.issuedQuantity
            }
          }
        });
      }
      return batch;
    });
  },
  async adjust(batchId, quantity, reason, referenceId, actorUserId) {
    return database.$transaction(async (transaction) => {
      const batch = await transaction.inventoryBatch.findUniqueOrThrow({ where: { id: batchId } });
      const availableQuantity = batch.availableQuantity + quantity;
      if (availableQuantity < 0) return null;
      const updated = await transaction.inventoryBatch.update({
        where: { id: batchId },
        data: {
          availableQuantity,
          status: availableQuantity === 0 && batch.reservedQuantity === 0 ? 'DEPLETED' : 'AVAILABLE'
        },
        include
      });
      const movementType = quantity > 0 ? 'ADJUST_IN' : 'ADJUST_OUT';
      const movement = await transaction.stockMovement.create({
        data: {
          batchId,
          type: movementType,
          quantity: Math.abs(quantity),
          availableAfter: availableQuantity,
          reservedAfter: batch.reservedQuantity,
          referenceType: 'ADJUSTMENT',
          referenceId,
          reason,
          actorUserId
        }
      });
      if (typeof transaction.outboxEvent?.upsert === 'function') {
        await transaction.outboxEvent.upsert({
          where: { idempotencyKey: `inventory-stock-moved-${movement.id}` },
          update: {},
          create: {
            eventName: 'inventory.stock_moved',
            aggregateType: 'INVENTORY_BATCH',
            aggregateId: batchId,
            idempotencyKey: `inventory-stock-moved-${movement.id}`,
            payload: {
              movementId: movement.id,
              batchId,
              batchNumber: updated.batchNumber,
              itemName: updated.item?.name ?? 'Goods',
              unit: updated.item?.unit ?? 'unit',
              movementType,
              quantity: Math.abs(quantity),
              delta: quantity,
              availableAfter: availableQuantity,
              reservedAfter: updated.reservedQuantity,
              issuedAfter: updated.issuedQuantity,
              reason: reason ?? null
            }
          }
        });
      }
      return updated;
    });
  },
  async reserve(data) { return database.$transaction(async (transaction) => { const batch = await transaction.inventoryBatch.findUniqueOrThrow({ where: { id: data.batchId } }); if (batch.status !== 'AVAILABLE' || batch.availableQuantity < data.quantity || (batch.expiresAt && batch.expiresAt <= new Date())) return null; const updated = await transaction.inventoryBatch.update({ where: { id: batch.id }, data: { availableQuantity: { decrement: data.quantity }, reservedQuantity: { increment: data.quantity }, status: batch.availableQuantity === data.quantity ? 'RESERVED' : 'AVAILABLE' } }); const reservation = await transaction.inventoryReservation.create({ data }); await transaction.stockMovement.create({ data: { batchId: batch.id, type: 'RESERVE', quantity: data.quantity, availableAfter: updated.availableQuantity, reservedAfter: updated.reservedQuantity, referenceType: 'RESERVATION', referenceId: reservation.id, actorUserId: data.createdByUserId } }); return reservation; }); },
  findReservation(id) { return database.inventoryReservation.findUnique({ where: { id }, include: { batch: true } }); },
  findReservationByTarget(batchId, targetType, targetId) { return database.inventoryReservation.findUnique({ where: { batchId_targetType_targetId: { batchId, targetType, targetId } }, include: { batch: true } }); },
  async releaseReservation(reservation, status, actorUserId) { return database.$transaction(async (transaction) => { const claimed = await transaction.inventoryReservation.updateMany({ where: { id: reservation.id, status: 'ACTIVE' }, data: { status } }); if (!claimed.count) return null; const updated = await transaction.inventoryBatch.update({ where: { id: reservation.batchId }, data: { availableQuantity: { increment: reservation.quantity }, reservedQuantity: { decrement: reservation.quantity }, status: 'AVAILABLE' } }); await transaction.stockMovement.create({ data: { batchId: reservation.batchId, type: 'RELEASE', quantity: reservation.quantity, availableAfter: updated.availableQuantity, reservedAfter: updated.reservedQuantity, referenceType: 'RESERVATION', referenceId: reservation.id, actorUserId } }); return transaction.inventoryReservation.findUniqueOrThrow({ where: { id: reservation.id } }); }); },
  async fulfillReservation(reservation, actorUserId) { return database.$transaction(async (transaction) => { const claimed = await transaction.inventoryReservation.updateMany({ where: { id: reservation.id, status: 'ACTIVE' }, data: { status: 'FULFILLED' } }); if (!claimed.count) return null; const updated = await transaction.inventoryBatch.update({ where: { id: reservation.batchId }, data: { reservedQuantity: { decrement: reservation.quantity }, issuedQuantity: { increment: reservation.quantity }, status: reservation.batch.availableQuantity === 0 && reservation.batch.reservedQuantity === reservation.quantity ? 'DEPLETED' : reservation.batch.status } }); await transaction.stockMovement.create({ data: { batchId: reservation.batchId, type: 'ISSUE', quantity: reservation.quantity, availableAfter: updated.availableQuantity, reservedAfter: updated.reservedQuantity, referenceType: 'RESERVATION', referenceId: reservation.id, actorUserId } }); return transaction.inventoryReservation.findUniqueOrThrow({ where: { id: reservation.id } }); }); },
  activeReservationsDue(now) { return database.inventoryReservation.findMany({ where: { status: 'ACTIVE', expiresAt: { lte: now } }, include: { batch: true } }); },
  batchesExpired(now) { return database.inventoryBatch.findMany({ where: { status: { in: ['AVAILABLE','RESERVED'] }, expiresAt: { lte: now } }, include }); },
  async expireBatch(batch, actorUserId) {
    return database.$transaction(async (transaction) => {
      const unavailable = batch.availableQuantity;
      const updated = await transaction.inventoryBatch.update({
        where: { id: batch.id },
        data: { availableQuantity: 0, damagedQuantity: { increment: unavailable }, status: 'EXPIRED' },
        include
      });
      const movement = await transaction.stockMovement.create({
        data: {
          batchId: batch.id,
          type: 'EXPIRY',
          quantity: unavailable,
          availableAfter: 0,
          reservedAfter: batch.reservedQuantity,
          referenceType: 'EXPIRY',
          referenceId: batch.id,
          actorUserId
        }
      });
      if (unavailable > 0 && typeof transaction.outboxEvent?.upsert === 'function') {
        await transaction.outboxEvent.upsert({
          where: { idempotencyKey: `inventory-stock-moved-${movement.id}` },
          update: {},
          create: {
            eventName: 'inventory.stock_moved',
            aggregateType: 'INVENTORY_BATCH',
            aggregateId: batch.id,
            idempotencyKey: `inventory-stock-moved-${movement.id}`,
            payload: {
              movementId: movement.id,
              batchId: batch.id,
              batchNumber: updated.batchNumber,
              itemName: updated.item?.name ?? 'Goods',
              unit: updated.item?.unit ?? 'unit',
              movementType: 'EXPIRY',
              quantity: unavailable,
              delta: -unavailable,
              availableAfter: 0,
              reservedAfter: updated.reservedQuantity,
              issuedAfter: updated.issuedQuantity,
              reason: 'Batch expired'
            }
          }
        });
      }
      return updated;
    });
  },
  async createStockCount(data, actorUserId) {
    return database.$transaction(async (transaction) => {
      const count = await transaction.stockCount.create({
        data: { locationId: data.locationId, openedByUserId: actorUserId, notes: data.notes }
      });
      for (const input of data.lines) {
        const batch = await transaction.inventoryBatch.findUniqueOrThrow({
          where: { id: input.batchId },
          include: { item: true }
        });
        if (batch.locationId !== data.locationId) throw new Error('COUNT_LOCATION_MISMATCH');
        const expected = batch.availableQuantity + batch.reservedQuantity;
        const variance = input.countedQuantity - expected;
        if (batch.availableQuantity + variance < 0) throw new Error('COUNT_RESERVED_SHORTAGE');
        const updated = await transaction.inventoryBatch.update({
          where: { id: batch.id },
          data: { availableQuantity: { increment: variance } }
        });
        await transaction.stockCountLine.create({
          data: {
            stockCountId: count.id,
            batchId: batch.id,
            expectedQuantity: expected,
            countedQuantity: input.countedQuantity,
            variance,
            reason: input.reason
          }
        });
        if (variance !== 0) {
          const movement = await transaction.stockMovement.create({
            data: {
              batchId: batch.id,
              type: 'COUNT_CORRECTION',
              quantity: Math.abs(variance),
              availableAfter: updated.availableQuantity,
              reservedAfter: updated.reservedQuantity,
              referenceType: 'STOCK_COUNT',
              referenceId: count.id,
              reason: input.reason,
              actorUserId
            }
          });
          if (typeof transaction.outboxEvent?.upsert === 'function') {
            await transaction.outboxEvent.upsert({
              where: { idempotencyKey: `inventory-stock-moved-${movement.id}` },
              update: {},
              create: {
                eventName: 'inventory.stock_moved',
                aggregateType: 'INVENTORY_BATCH',
                aggregateId: batch.id,
                idempotencyKey: `inventory-stock-moved-${movement.id}`,
                payload: {
                  movementId: movement.id,
                  batchId: batch.id,
                  batchNumber: batch.batchNumber,
                  itemName: batch.item?.name ?? 'Goods',
                  unit: batch.item?.unit ?? 'unit',
                  movementType: 'COUNT_CORRECTION',
                  quantity: Math.abs(variance),
                  delta: variance,
                  availableAfter: updated.availableQuantity,
                  reservedAfter: updated.reservedQuantity,
                  issuedAfter: updated.issuedQuantity,
                  reason: input.reason ?? 'Physical stock count variance'
                }
              }
            });
          }
        }
      }
      return transaction.stockCount.update({
        where: { id: count.id },
        data: { status: 'CLOSED', closedByUserId: actorUserId, closedAt: new Date() },
        include: { lines: true }
      });
    });
  }
}; }
export const inventoryRepository = createInventoryRepository();
