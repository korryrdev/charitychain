'use strict';

import { prisma } from '@charitychain/database';
import { blindIndex } from '../../security/encryption.js';
const include = { student: { select: { id: true, userId: true, registrationNumber: true, fullName: true, verifiedPhone: true } }, semester: true, lines: { include: { batch: { include: { item: { include: { category: true } }, location: true } }, reservation: true }, orderBy: { createdAt: 'asc' } } };
export function createGoodsCollectionsRepository(database = prisma) { return {
  activePolicy() { return database.goodsCollectionPolicy.findFirst({ where: { active: true }, orderBy: { createdAt: 'desc' } }); },
  findStudentByUserId(userId) { return database.student.findUnique({ where: { userId } }); },
  availableBatches() { return database.inventoryBatch.findMany({ where: { status: 'AVAILABLE', availableQuantity: { gt: 0 }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, include: { item: { include: { category: true } } }, orderBy: [{ item: { category: { code: 'asc' } } }, { receivedAt: 'asc' }] }); },
  listForStudent(studentId) { return database.goodsCollection.findMany({ where: { studentId }, include, orderBy: { createdAt: 'desc' } }); },
  async eligibilityContext(registrationNumber, cooldownSince) { const student = await database.student.findUnique({ where: { registrationNumber }, include: { aidRecords: true, financeBlocks: true } }); if (!student) return { student: null }; const semester = await database.academicSemester.findFirst({ where: { active: true }, orderBy: { startsAt: 'desc' } }); const [financial, recentCollection] = semester ? await database.$transaction([database.studentFinancialRecord.findUnique({ where: { studentId_semesterId: { studentId: student.id, semesterId: semester.id } } }), database.goodsCollection.findFirst({ where: { studentId: student.id, status: 'RELEASED', releasedAt: { gte: cooldownSince } }, orderBy: { releasedAt: 'desc' } })]) : [null,null]; return { student, semester, financial, recentCollection }; },
  batches(ids) { return database.inventoryBatch.findMany({ where: { id: { in: ids } }, include: { item: { include: { category: true } }, location: true } }); },
  find(id) { return database.goodsCollection.findUnique({ where: { id }, include }); },
  async listQueue({ status, search, page, pageSize }) { const where = { status, ...(search ? { OR: [{ reference: { contains: search, mode: 'insensitive' } }, { student: { registrationNumber: { contains: search, mode: 'insensitive' } } }, { student: { fullName: { contains: search, mode: 'insensitive' } } }] } : {}) }; const orderBy = status === 'CONFIRMED' ? { confirmedAt: 'asc' } : { reservedAt: 'desc' }; const [items,total] = await database.$transaction([database.goodsCollection.findMany({ where, include, orderBy, skip: (page-1)*pageSize, take: pageSize }), database.goodsCollection.count({ where })]); return { items,total,page,pageSize }; },
  async createWithReservations(data, lines, expiresAt) { return database.$transaction(async (tx) => { const collection = await tx.goodsCollection.create({ data }); for (const line of lines) { await tx.$queryRaw`SELECT "id" FROM "inventory_batches" WHERE "id" = ${line.batchId}::uuid FOR UPDATE`; const batch = await tx.inventoryBatch.findUniqueOrThrow({ where: { id: line.batchId }, include: { item: { include: { category: true } } } }); if (batch.status !== 'AVAILABLE' || batch.availableQuantity < line.quantity || (batch.expiresAt && batch.expiresAt <= new Date())) throw new Error('STOCK_UNAVAILABLE'); const updated = await tx.inventoryBatch.update({ where: { id: batch.id }, data: { availableQuantity: { decrement: line.quantity }, reservedQuantity: { increment: line.quantity }, status: batch.availableQuantity === line.quantity ? 'RESERVED' : 'AVAILABLE' } }); const reservation = await tx.inventoryReservation.create({ data: { batchId: batch.id, targetType: 'GOODS_COLLECTION', targetId: collection.id, quantity: line.quantity, expiresAt, createdByUserId: data.clerkUserId } }); await tx.stockMovement.create({ data: { batchId: batch.id, type: 'RESERVE', quantity: line.quantity, availableAfter: updated.availableQuantity, reservedAfter: updated.reservedQuantity, referenceType: 'GOODS_COLLECTION', referenceId: collection.id, actorUserId: data.clerkUserId } }); await tx.goodsCollectionLine.create({ data: { collectionId: collection.id, batchId: batch.id, reservationId: reservation.id, categoryCode: batch.item.category.code, itemName: batch.item.name, unit: batch.item.unit, quantity: line.quantity } }); } return tx.goodsCollection.findUniqueOrThrow({ where: { id: collection.id }, include }); }); },
  attachConfirmation(id, confirmationRequestId) { return database.goodsCollection.update({ where: { id }, data: { confirmationRequestId }, include }); },
  async decide(collection, accepted, actorUserId = null) { return database.$transaction(async (tx) => { await tx.$queryRaw`SELECT "id" FROM "goods_collections" WHERE "id" = ${collection.id}::uuid FOR UPDATE`; const current = await tx.goodsCollection.findUniqueOrThrow({ where: { id: collection.id }, include: { lines: { include: { reservation: { include: { batch: true } } } } } }); if (current.status !== 'PENDING_CONFIRMATION') return tx.goodsCollection.findUniqueOrThrow({ where: { id: current.id }, include }); if (accepted) return tx.goodsCollection.update({ where: { id: current.id }, data: { status: 'CONFIRMED', confirmedAt: new Date() }, include }); for (const line of current.lines) { const reservation = line.reservation; if (reservation.status !== 'ACTIVE') continue; await tx.inventoryReservation.update({ where: { id: reservation.id }, data: { status: 'RELEASED' } }); const batch = await tx.inventoryBatch.update({ where: { id: reservation.batchId }, data: { availableQuantity: { increment: reservation.quantity }, reservedQuantity: { decrement: reservation.quantity }, status: 'AVAILABLE' } }); await tx.stockMovement.create({ data: { batchId: reservation.batchId, type: 'RELEASE', quantity: reservation.quantity, availableAfter: batch.availableQuantity, reservedAfter: batch.reservedQuantity, referenceType: 'GOODS_COLLECTION', referenceId: current.id, actorUserId } }); } return tx.goodsCollection.update({ where: { id: current.id }, data: { status: 'REJECTED', rejectedAt: new Date() }, include }); }); },
  async expire(collection, actorUserId = null) { return database.$transaction(async (tx) => { await tx.$queryRaw`SELECT "id" FROM "goods_collections" WHERE "id" = ${collection.id}::uuid FOR UPDATE`; const current = await tx.goodsCollection.findUniqueOrThrow({ where: { id: collection.id }, include: { lines: { include: { reservation: { include: { batch: true } } } } } }); if (!['PENDING_CONFIRMATION','CONFIRMED'].includes(current.status)) return tx.goodsCollection.findUniqueOrThrow({ where: { id: current.id }, include }); for (const line of current.lines) { const reservation = line.reservation; if (reservation.status !== 'ACTIVE') continue; await tx.inventoryReservation.update({ where: { id: reservation.id }, data: { status: 'EXPIRED' } }); const batch = await tx.inventoryBatch.update({ where: { id: reservation.batchId }, data: { availableQuantity: { increment: reservation.quantity }, reservedQuantity: { decrement: reservation.quantity }, status: 'AVAILABLE' } }); await tx.stockMovement.create({ data: { batchId: reservation.batchId, type: 'RELEASE', quantity: reservation.quantity, availableAfter: batch.availableQuantity, reservedAfter: batch.reservedQuantity, referenceType: 'GOODS_COLLECTION_EXPIRY', referenceId: current.id, actorUserId } }); } return tx.goodsCollection.update({ where: { id: current.id }, data: { status: 'EXPIRED', cancelledAt: new Date() }, include }); }); },
  async release(collection, actorUserId) {
    return database.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "goods_collections" WHERE "id" = ${collection.id}::uuid FOR UPDATE`;
      const current = await tx.goodsCollection.findUniqueOrThrow({
        where: { id: collection.id },
        include: {
          student: { select: { registrationNumber: true } },
          lines: { include: { reservation: { include: { batch: true } } } }
        }
      });
      if (current.status !== 'CONFIRMED') throw new Error('COLLECTION_NOT_CONFIRMED');
      const studentRegHash = current.student?.registrationNumber
        ? blindIndex(current.student.registrationNumber)
        : null;
      for (const line of current.lines) {
        const reservation = line.reservation;
        if (reservation.status !== 'ACTIVE' || reservation.expiresAt <= new Date()) {
          throw new Error('RESERVATION_UNAVAILABLE');
        }
        await tx.inventoryReservation.update({
          where: { id: reservation.id },
          data: { status: 'FULFILLED' }
        });
        const batch = await tx.inventoryBatch.update({
          where: { id: reservation.batchId },
          data: {
            reservedQuantity: { decrement: reservation.quantity },
            issuedQuantity: { increment: reservation.quantity },
            status:
              reservation.batch.availableQuantity === 0 &&
              reservation.batch.reservedQuantity === reservation.quantity
                ? 'DEPLETED'
                : reservation.batch.status
          }
        });
        const movement = await tx.stockMovement.create({
          data: {
            batchId: reservation.batchId,
            type: 'ISSUE',
            quantity: reservation.quantity,
            availableAfter: batch.availableQuantity,
            reservedAfter: batch.reservedQuantity,
            referenceType: 'GOODS_COLLECTION',
            referenceId: current.id,
            actorUserId
          }
        });
        if (typeof tx.outboxEvent?.upsert === 'function') {
          await tx.outboxEvent.upsert({
            where: { idempotencyKey: `goods-released-${current.id}-${line.id}` },
            update: {},
            create: {
              eventName: 'goods.released',
              aggregateType: 'INVENTORY_BATCH',
              aggregateId: reservation.batchId,
              idempotencyKey: `goods-released-${current.id}-${line.id}`,
              payload: {
                movementId: movement.id,
                collectionId: current.id,
                collectionReference: current.reference,
                batchId: reservation.batchId,
                batchNumber: batch.batchNumber,
                itemName: line.itemName,
                unit: line.unit,
                quantityIssued: reservation.quantity,
                availableAfter: batch.availableQuantity,
                reservedAfter: batch.reservedQuantity,
                issuedAfter: batch.issuedQuantity,
                studentRegHash
              }
            }
          });
        }
      }
      await tx.studentAssistanceHistory.create({
        data: {
          studentId: current.studentId,
          semesterId: current.semesterId,
          assistanceType: 'GOODS',
          providerName: 'CharityChain Foundation',
          amount: 0,
          reference: current.reference,
          providedAt: new Date()
        }
      });
      return tx.goodsCollection.update({
        where: { id: current.id },
        data: { status: 'RELEASED', releasedByUserId: actorUserId, releasedAt: new Date() },
        include
      });
    });
  }
}; }
export const goodsCollectionsRepository = createGoodsCollectionsRepository();
