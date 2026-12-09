import { prisma } from '@charitychain/database';
import { afterAll, describe, expect, it } from 'vitest';
import { PERMISSIONS } from '../../src/constants/permissions.js';
import { authService } from '../../src/modules/auth/auth.service.js';
import { batchAndExpiryService } from '../../src/modules/inventory/batchAndExpiry.service.js';
import { inventoryService } from '../../src/modules/inventory/inventory.service.js';
import { reservationService } from '../../src/modules/inventory/reservation.service.js';
import { stockCountService } from '../../src/modules/inventory/stockCount.service.js';
import { physicalDonationInspectionService } from '../../src/modules/physicalDonations/physicalDonationInspection.service.js';
import { physicalDonationsService } from '../../src/modules/physicalDonations/physicalDonations.service.js';

const run = Date.now();
let clerk;
let inspector;
let manager;
let donation;
let location;
let batch;
const clerkAuth = () => ({ user: clerk, permissions: [PERMISSIONS.PHYSICAL_DONATION_RECORD] });
const inspectorAuth = () => ({ user: inspector, permissions: [PERMISSIONS.PHYSICAL_DONATION_INSPECT] });
const managerAuth = () => ({ user: manager, permissions: [PERMISSIONS.INVENTORY_READ, PERMISSIONS.INVENTORY_MANAGE] });

afterAll(async () => {
  const userIds = [clerk?.id, inspector?.id, manager?.id].filter(Boolean);
  const batches = await prisma.inventoryBatch.findMany({ where: { sourcePhysicalDonationLine: { donation: { clerkUserId: { in: userIds } } } }, select: { id: true, itemId: true, locationId: true } });
  const batchIds = batches.map(({ id }) => id);
  await prisma.stockCountLine.deleteMany({ where: { batchId: { in: batchIds } } });
  await prisma.stockCount.deleteMany({ where: { locationId: { in: batches.map(({ locationId }) => locationId) } } });
  await prisma.stockMovement.deleteMany({ where: { batchId: { in: batchIds } } });
  await prisma.inventoryReservation.deleteMany({ where: { batchId: { in: batchIds } } });
  await prisma.inventoryBatch.deleteMany({ where: { id: { in: batchIds } } });
  await prisma.inventoryItem.deleteMany({
    where: {
      OR: [
        { id: { in: batches.map(({ itemId }) => itemId) } },
        { category: { code: { startsWith: `TEST_${run}` } } }
      ]
    }
  });
  await prisma.inventoryCategory.deleteMany({ where: { code: { startsWith: `TEST_${run}` } } });
  await prisma.inventoryLocation.deleteMany({ where: { code: { startsWith: `TEST-${run}` } } });
  const physical = await prisma.physicalDonation.findMany({ where: { clerkUserId: { in: userIds } }, select: { id: true } });
  const physicalIds = physical.map(({ id }) => id);
  const lotCodes = physicalIds.flatMap((id) => {
    const short = id.replace(/-/g, '').slice(0, 12).toUpperCase();
    return [`PHY-${short}`, `PHY-${short}-GOODS`, `PHY-${short}-CASH`];
  });
  const lots = await prisma.donationLot.findMany({ where: { receiptCode: { in: lotCodes } }, select: { id: true } });
  const lotIds = lots.map(({ id }) => id);
  if (lotIds.length > 0) {
    await prisma.outboxEvent.deleteMany({ where: { aggregateId: { in: lotIds } } });
    await prisma.donationLot.deleteMany({ where: { id: { in: lotIds } } });
  }
  await prisma.physicalDonationInspection.deleteMany({ where: { physicalDonationId: { in: physicalIds } } });
  await prisma.physicalDonationLine.deleteMany({ where: { physicalDonationId: { in: physicalIds } } });
  await prisma.physicalDonation.deleteMany({ where: { id: { in: physicalIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
});

describe('Section 13 inventory and append-only stock control', () => {
  it('rejects unconfirmed goods and receives accepted lines exactly once', async () => {
    clerk = (await authService.register({ name: 'Inventory Clerk', email: `inventory-clerk-${run}@example.test`, password: 'Section13-Strong-Password-42!' })).user;
    inspector = (await authService.register({ name: 'Inventory Inspector', email: `inventory-inspector-${run}@example.test`, password: 'Section13-Strong-Password-42!' })).user;
    manager = (await authService.register({ name: 'Inventory Manager', email: `inventory-manager-${run}@example.test`, password: 'Section13-Strong-Password-42!' })).user;
    location = await inventoryService.createLocation(managerAuth(), { code: `TEST-${run}-MAIN`, name: 'Test Main Store' });
    donation = await physicalDonationsService.create(clerkAuth(), { donorName: 'Inventory Donor', donorPhone: '254712345678', kind: 'GOODS', lines: [{ lineType: 'GOODS', itemName: 'Bathing soap', category: 'Hygiene', quantity: 10, unit: 'bars' }] });
    await expect(inventoryService.receivePhysicalDonation(managerAuth(), donation.id, { locationId: location.id, lines: [] })).rejects.toMatchObject({ code: 'CONFLICT' });
    donation = await physicalDonationsService.submit(clerkAuth(), donation.id);
    donation = await physicalDonationsService.recordDonorDecision(donation.id, true);
    donation = await physicalDonationInspectionService.inspect(inspectorAuth(), donation.id, { decision: 'ACCEPTED', lines: [{ lineId: donation.lines[0].id, acceptedQuantity: 10, approvedUnitValue: 75 }] });
    const input = { locationId: location.id, lines: [{ lineId: donation.lines[0].id, batchNumber: `BATCH-${run}-1`, expiresAt: new Date(Date.now() + 86400000) }] };
    // Catalog only: an item no administrator has approved cannot be received, and nothing is created on the way.
    await expect(inventoryService.receivePhysicalDonation(managerAuth(), donation.id, input)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await prisma.inventoryBatch.count({ where: { sourcePhysicalDonationLineId: donation.lines[0].id } })).toBe(0);
    const category = await prisma.inventoryCategory.create({ data: { code: `TEST_${run}_HYGIENE`, name: 'Hygiene' } });
    await prisma.inventoryItem.create({ data: { categoryId: category.id, sku: `TEST-${run}-SOAP`, name: 'Bathing soap', normalizedName: 'bathing soap', unit: 'bars' } });
    [batch] = await inventoryService.receivePhysicalDonation(managerAuth(), donation.id, input);
    const [replay] = await inventoryService.receivePhysicalDonation(managerAuth(), donation.id, input);
    expect(replay.id).toBe(batch.id);
    expect(batch).toMatchObject({ receivedQuantity: 10, availableQuantity: 10, reservedQuantity: 0, status: 'AVAILABLE' });
    expect(await prisma.stockMovement.count({ where: { batchId: batch.id, type: 'RECEIPT' } })).toBe(1);
  }, 30_000);

  it('prevents oversubscription and records reservation release and issue movements', async () => {
    await expect(reservationService.reserve(managerAuth(), { batchId: batch.id, targetType: 'TEST', targetId: 'too-large', quantity: 11, expiresAt: new Date(Date.now() + 60000) })).rejects.toMatchObject({ code: 'CONFLICT' });
    const reservation = await reservationService.reserve(managerAuth(), { batchId: batch.id, targetType: 'TEST', targetId: 'release-me', quantity: 4, expiresAt: new Date(Date.now() + 60000) });
    const replay = await reservationService.reserve(managerAuth(), { batchId: batch.id, targetType: 'TEST', targetId: 'release-me', quantity: 4, expiresAt: new Date(Date.now() + 60000) });
    expect(replay.id).toBe(reservation.id);
    await reservationService.release(managerAuth(), reservation.id);
    const issue = await reservationService.reserve(managerAuth(), { batchId: batch.id, targetType: 'TEST', targetId: 'issue-me', quantity: 3, expiresAt: new Date(Date.now() + 60000) });
    await reservationService.fulfill(managerAuth(), issue.id);
    const stored = await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(stored).toMatchObject({ availableQuantity: 7, reservedQuantity: 0, issuedQuantity: 3 });
    expect((await prisma.stockMovement.findMany({ where: { batchId: batch.id }, orderBy: { createdAt: 'asc' } })).map((movement) => movement.type)).toEqual(['RECEIPT','RESERVE','RELEASE','RESERVE','ISSUE']);
  }, 30_000);

  it('requires reasoned adjustments and records stock-count correction', async () => {
    await expect(inventoryService.adjust(managerAuth(), batch.id, { quantity: -8, reason: 'Invalid excessive reduction', referenceId: 'ADJ-NEGATIVE' })).rejects.toMatchObject({ code: 'CONFLICT' });
    await inventoryService.adjust(managerAuth(), batch.id, { quantity: 2, reason: 'Recovered sealed stock', referenceId: 'ADJ-SECTION13-1' });
    const count = await stockCountService.count(managerAuth(), { locationId: location.id, notes: 'Quarterly verification', lines: [{ batchId: batch.id, countedQuantity: 8, reason: 'One damaged bar found' }] });
    expect(count.status).toBe('CLOSED');
    expect(count.lines[0]).toMatchObject({ expectedQuantity: 9, countedQuantity: 8, variance: -1 });
    expect((await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } })).availableQuantity).toBe(8);
    expect(await prisma.stockMovement.count({ where: { batchId: batch.id, type: 'COUNT_CORRECTION' } })).toBe(1);
  }, 30_000);

  it('expires available stock and preserves its movement evidence', async () => {
    await prisma.inventoryBatch.update({ where: { id: batch.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await batchAndExpiryService.expireDue(new Date(), manager.id);
    expect(expired.map(({ id }) => id)).toContain(batch.id);
    const stored = await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(stored).toMatchObject({ status: 'EXPIRED', availableQuantity: 0, damagedQuantity: 8 });
    expect(await prisma.stockMovement.count({ where: { batchId: batch.id, type: 'EXPIRY' } })).toBe(1);
    await expect(inventoryService.adjust(managerAuth(), batch.id, { quantity: 1, reason: 'Should remain closed', referenceId: 'ADJ-EXPIRED' })).rejects.toMatchObject({ code: 'CONFLICT' });
  }, 30_000);

  it('lets administrators manage accepted goods items and controls donor catalog visibility', async () => {
    const category = await inventoryService.createCategory(managerAuth(), {
      code: `TEST_${run}_CATALOG`,
      name: 'Admin Managed Goods'
    });

    const created = await inventoryService.createItem(managerAuth(), {
      categoryId: category.id,
      name: `Admin Rice ${run}`,
      unit: 'kg'
    });
    expect(created).toMatchObject({ name: `Admin Rice ${run}`, unit: 'kg', active: true });

    // Duplicate name + unit in same category is rejected.
    await expect(
      inventoryService.createItem(managerAuth(), {
        categoryId: category.id,
        name: `Admin Rice ${run}`,
        unit: 'kg'
      })
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    // Active item in active category is visible to donors.
    const visibleBefore = await inventoryService.listGoodsCatalogForDonors();
    expect(visibleBefore.map((entry) => entry.id)).toContain(created.id);

    // Hiding the item immediately removes it from the donor catalog.
    await inventoryService.updateItem(managerAuth(), created.id, { active: false });
    const visibleWhenHidden = await inventoryService.listGoodsCatalogForDonors();
    expect(visibleWhenHidden.map((entry) => entry.id)).not.toContain(created.id);

    // Re-enabling item and disabling its category also hides it from donors.
    await inventoryService.updateItem(managerAuth(), created.id, { active: true });
    await inventoryService.updateCategory(managerAuth(), category.id, { active: false });
    const visibleWhenCategoryInactive = await inventoryService.listGoodsCatalogForDonors();
    expect(visibleWhenCategoryInactive.map((entry) => entry.id)).not.toContain(created.id);

    // Category containing an item cannot be deleted until its items are removed.
    await expect(inventoryService.deleteCategory(managerAuth(), category.id)).rejects.toMatchObject({ code: 'CONFLICT' });

    // Item with existing stock batches cannot be hard-deleted.
    await expect(inventoryService.deleteItem(managerAuth(), batch.item.id)).rejects.toMatchObject({ code: 'CONFLICT' });

    // Unused item and its empty category can be deleted cleanly.
    await expect(inventoryService.deleteItem(managerAuth(), created.id)).resolves.toEqual({ id: created.id, deleted: true });
    await expect(inventoryService.deleteCategory(managerAuth(), category.id)).resolves.toEqual({ id: category.id, deleted: true });
  }, 30_000);
});
