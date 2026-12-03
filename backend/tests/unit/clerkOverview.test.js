import { describe, expect, it, vi } from 'vitest';
import { createClerkOverviewService, startOfKenyaDay } from '../../src/modules/clerkOverview/clerkOverview.service.js';

const NOW = new Date('2026-11-30T10:00:00.000Z');

function fakeRepository(overrides = {}) {
  return {
    receiptStatusCounts: vi.fn().mockResolvedValue([
      { status: 'AWAITING_DONOR_CONFIRMATION', _count: { _all: 3 } },
      { status: 'CONFIRMED', _count: { _all: 2 } },
      { status: 'INSPECTION', _count: { _all: 1 } },
      { status: 'DEPOSIT_PENDING', _count: { _all: 4 } },
      { status: 'RECONCILED', _count: { _all: 99 } }
    ]),
    confirmedReceiptsRecordedByOthers: vi.fn().mockResolvedValue(1),
    receiptsCreatedSince: vi.fn().mockResolvedValue(5),
    receiptsRejectedSince: vi.fn().mockResolvedValue(2),
    recentReceipts: vi.fn().mockResolvedValue([
      { id: 'r1', donorName: 'Amina', kind: 'GOODS', status: 'CONFIRMED', createdAt: NOW, lines: [{ id: 'l1' }, { id: 'l2' }] }
    ]),
    stockTotals: vi.fn().mockResolvedValue({ _sum: { availableQuantity: 120, reservedQuantity: 8 }, _count: { _all: 14 } }),
    stockByItem: vi.fn().mockResolvedValue([
      { itemId: 'soap', _sum: { availableQuantity: 4 } },
      { itemId: 'rice', _sum: { availableQuantity: 250 } },
      { itemId: 'gloves', _sum: { availableQuantity: 0 } },
      { itemId: 'pens', _sum: { availableQuantity: 10 } }
    ]),
    itemsByIds: vi.fn().mockResolvedValue([
      { id: 'gloves', name: 'Disposable gloves', unit: 'box' },
      { id: 'soap', name: 'Bar soap', unit: 'bar' },
      { id: 'pens', name: 'Pens', unit: 'box' }
    ]),
    countExpiring: vi.fn().mockResolvedValue(1),
    expiringBatches: vi.fn().mockResolvedValue([
      { id: 'b1', expiresAt: new Date('2026-12-10T00:00:00.000Z'), availableQuantity: 6, reservedQuantity: 2, item: { name: 'Juice drinks', unit: 'carton' } }
    ]),
    collectionStatusCounts: vi.fn().mockResolvedValue([
      { status: 'CONFIRMED', _count: { _all: 2 } },
      { status: 'PENDING_CONFIRMATION', _count: { _all: 3 } },
      { status: 'RELEASED', _count: { _all: 40 } }
    ]),
    collectionsReleasedSince: vi.fn().mockResolvedValue(1),
    ...overrides
  };
}

const service = (repository) => createClerkOverviewService(repository, () => NOW);
const clerk = { permissions: ['physical-donation:record', 'confirmation:manage', 'inventory:read', 'goods-collection:record', 'goods-collection:release'] };

describe('clerk overview', () => {
  it('summarises receipts by workflow stage and ignores finished ones', async () => {
    const { receipts } = await service(fakeRepository()).getOverview(clerk);
    expect(receipts).toMatchObject({ awaitingDonorConfirmation: 3, readyForInspection: 3, depositPending: 4, rejectedRecently: 2, recordedToday: 5 });
    expect(receipts.recent).toEqual([expect.objectContaining({ id: 'r1', donorName: 'Amina', lineCount: 2 })]);
  });

  it('tells an inspector only about confirmed receipts someone else recorded', async () => {
    const repository = fakeRepository();
    const inspector = { user: { id: 'u1' }, permissions: [...clerk.permissions, 'physical-donation:inspect'] };
    const { receipts } = await service(repository).getOverview(inspector);
    expect(repository.confirmedReceiptsRecordedByOthers).toHaveBeenCalledWith('u1');
    // 3 confirmed in total, 1 of them recorded by someone else, so 2 are the inspector's own.
    expect(receipts.readyForInspection).toBe(1);
    expect(receipts.awaitingAnotherInspector).toBe(2);
  });

  it('does not query inspectability for accounts that cannot inspect', async () => {
    const repository = fakeRepository();
    const { receipts } = await service(repository).getOverview(clerk);
    expect(repository.confirmedReceiptsRecordedByOthers).not.toHaveBeenCalled();
    expect(receipts.awaitingAnotherInspector).toBe(0);
  });

  it('reports stock totals, expiring batches and the lowest-stock items first', async () => {
    const { inventory, thresholds } = await service(fakeRepository()).getOverview(clerk);
    expect(thresholds).toMatchObject({ lowStockUnits: 10, expiryWindowDays: 30 });
    expect(inventory).toMatchObject({ availableUnits: 120, reservedUnits: 8, activeBatches: 14, expiringSoon: 1, lowStockItems: 3 });
    expect(inventory.lowStock.map((item) => item.name)).toEqual(['Disposable gloves', 'Bar soap', 'Pens']);
    expect(inventory.expiring).toEqual([expect.objectContaining({ itemName: 'Juice drinks', quantity: 8 })]);
  });

  it('counts collections waiting on the clerk versus waiting on the student', async () => {
    const { collections } = await service(fakeRepository()).getOverview(clerk);
    expect(collections).toEqual({ awaitingRelease: 2, awaitingStudentConfirmation: 3, releasedToday: 1 });
  });

  it('returns and queries only the sections the caller may use', async () => {
    const repository = fakeRepository();
    const overview = await service(repository).getOverview({ permissions: ['inventory:read'] });
    expect(overview.receipts).toBeNull();
    expect(overview.collections).toBeNull();
    expect(overview.inventory).not.toBeNull();
    expect(repository.receiptStatusCounts).not.toHaveBeenCalled();
    expect(repository.collectionStatusCounts).not.toHaveBeenCalled();
  });

  it('skips the item-name lookup when nothing is low on stock', async () => {
    const repository = fakeRepository({ stockByItem: vi.fn().mockResolvedValue([{ itemId: 'rice', _sum: { availableQuantity: 500 } }]) });
    const { inventory } = await service(repository).getOverview(clerk);
    expect(inventory.lowStockItems).toBe(0);
    expect(repository.itemsByIds).not.toHaveBeenCalled();
  });

  it('treats an empty database as zeros rather than failing', async () => {
    const repository = fakeRepository({
      receiptStatusCounts: vi.fn().mockResolvedValue([]),
      recentReceipts: vi.fn().mockResolvedValue([]),
      stockTotals: vi.fn().mockResolvedValue({ _sum: { availableQuantity: null, reservedQuantity: null }, _count: { _all: 0 } }),
      stockByItem: vi.fn().mockResolvedValue([]),
      countExpiring: vi.fn().mockResolvedValue(0),
      expiringBatches: vi.fn().mockResolvedValue([]),
      collectionStatusCounts: vi.fn().mockResolvedValue([])
    });
    const overview = await service(repository).getOverview(clerk);
    expect(overview.receipts.awaitingDonorConfirmation).toBe(0);
    expect(overview.inventory).toMatchObject({ availableUnits: 0, reservedUnits: 0, lowStock: [], expiring: [] });
    expect(overview.collections.awaitingRelease).toBe(0);
  });

  it('starts "today" at midnight Kenya time (UTC+3)', () => {
    expect(startOfKenyaDay(new Date('2026-11-30T10:00:00.000Z')).toISOString()).toBe('2026-11-29T21:00:00.000Z');
    // 22:00 UTC is already the next calendar day in Nairobi.
    expect(startOfKenyaDay(new Date('2026-11-30T22:00:00.000Z')).toISOString()).toBe('2026-11-30T21:00:00.000Z');
  });

  it('includes live blockchain anchor and outbox counts without BigInt serialization errors', async () => {
    const repo = {
      ...fakeRepository(),
      blockchainAnchorCounts: vi.fn().mockResolvedValue([
        { status: 'CONFIRMED', _count: { _all: 4 } },
        { status: 'QUEUED', _count: { _all: 1 } }
      ]),
      outboxEventCounts: vi.fn().mockResolvedValue([
        { status: 'PENDING', _count: { _all: 2 } },
        { status: 'PUBLISHED', _count: { _all: 5 } }
      ]),
      latestBlockchainAnchor: vi.fn().mockResolvedValue({
        id: 'anc-1',
        subjectKey: 'donation:phy-1',
        status: 'CONFIRMED',
        transactionHash: '0xabc123',
        blockNumber: 42n,
        submittedAt: NOW,
        confirmedAt: NOW,
        createdAt: NOW
      })
    };
    const service = createClerkOverviewService(repo, () => NOW, {
      enabled: true,
      network: 'polygon_amoy',
      contracts: { donationLedger: '0x1111111111111111111111111111111111111111' }
    });
    const overview = await service.getOverview({ permissions: ['physical_donation:record'] });
    expect(overview.blockchain).toEqual({
      enabled: true,
      network: 'polygon_amoy',
      contractsConfigured: true,
      confirmedAnchors: 4,
      pendingAnchors: 1,
      failedAnchors: 0,
      queuedOutbox: 2,
      publishedOutbox: 5,
      failedOutbox: 0,
      latestAnchor: {
        id: 'anc-1',
        subjectKey: 'donation:phy-1',
        status: 'CONFIRMED',
        transactionHash: '0xabc123',
        blockNumber: '42',
        anchoredAt: NOW.toISOString()
      }
    });
    expect(() => JSON.stringify(overview)).not.toThrow();
  });
});
