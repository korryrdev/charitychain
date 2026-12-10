import { prisma } from '@charitychain/database';

const STOCKED = ['AVAILABLE', 'RESERVED'];

// Read-only aggregate queries behind the clerk dashboard. Every method returns plain counts or
// small, bounded lists, so the dashboard never pulls whole tables into memory.
export function createClerkOverviewRepository(database = prisma) {
  return {
    receiptStatusCounts() {
      return database.physicalDonation.groupBy({ by: ['status'], _count: { _all: true } });
    },
    /** Confirmed receipts a given clerk did not record: the only ones they may inspect. */
    confirmedReceiptsRecordedByOthers(userId) {
      return database.physicalDonation.count({
        where: { status: { in: ['CONFIRMED', 'INSPECTION'] }, clerkUserId: { not: userId } }
      });
    },
    receiptsCreatedSince(since) {
      return database.physicalDonation.count({ where: { createdAt: { gte: since } } });
    },
    receiptsRejectedSince(since) {
      return database.physicalDonation.count({ where: { status: 'REJECTED', rejectedAt: { gte: since } } });
    },
    recentReceipts(take) {
      return database.physicalDonation.findMany({
        orderBy: { createdAt: 'desc' },
        take,
        select: { id: true, donorName: true, kind: true, status: true, createdAt: true, lines: { select: { id: true } } }
      });
    },
    stockTotals() {
      return database.inventoryBatch.aggregate({
        where: { status: { in: STOCKED } },
        _sum: { availableQuantity: true, reservedQuantity: true },
        _count: { _all: true }
      });
    },
    stockByItem() {
      return database.inventoryBatch.groupBy({
        by: ['itemId'],
        where: { status: { in: [...STOCKED, 'DEPLETED'] } },
        _sum: { availableQuantity: true }
      });
    },
    itemsByIds(ids) {
      return database.inventoryItem.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, unit: true } });
    },
    expiringWhere(now, until) {
      return { status: { in: STOCKED }, expiresAt: { gt: now, lte: until } };
    },
    countExpiring(now, until) {
      return database.inventoryBatch.count({ where: this.expiringWhere(now, until) });
    },
    expiringBatches(now, until, take) {
      return database.inventoryBatch.findMany({
        where: this.expiringWhere(now, until),
        orderBy: { expiresAt: 'asc' },
        take,
        select: {
          id: true,
          expiresAt: true,
          availableQuantity: true,
          reservedQuantity: true,
          item: { select: { name: true, unit: true } }
        }
      });
    },
    collectionStatusCounts() {
      return database.goodsCollection.groupBy({ by: ['status'], _count: { _all: true } });
    },
    collectionsReleasedSince(since) {
      return database.goodsCollection.count({ where: { status: 'RELEASED', releasedAt: { gte: since } } });
    },
    blockchainAnchorCounts() {
      return database.blockchainAnchor.groupBy({ by: ['status'], _count: { _all: true } });
    },
    outboxEventCounts() {
      return database.outboxEvent.groupBy({
        by: ['status'],
        where: {
          eventName: {
            in: [
              'donation.recorded',
              'daily_digest.anchored',
              'case.submitted',
              'case.authorized',
              'disbursement.recorded',
              'report.generated'
            ]
          }
        },
        _count: { _all: true }
      });
    },
    latestBlockchainAnchor() {
      return database.blockchainAnchor.findFirst({
        where: { status: { in: ['SUBMITTED', 'CONFIRMED'] } },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          subjectKey: true,
          status: true,
          transactionHash: true,
          blockNumber: true,
          submittedAt: true,
          confirmedAt: true,
          createdAt: true
        }
      });
    },
    async declarationCounts(now, startOfDay) {
      const [open, rejected, verifiedToday] = await database.$transaction([
        database.physicalDonationDeclaration.count({ where: { status: 'OPEN', expiresAt: { gt: now } } }),
        database.physicalDonationDeclaration.count({ where: { status: 'REJECTED' } }),
        database.physicalDonationDeclaration.count({ where: { status: 'VERIFIED', verifiedAt: { gte: startOfDay } } })
      ]);
      return { open, rejected, verifiedToday };
    },
    intakeReportData() {
      return database.physicalDonation.findMany({
        orderBy: { createdAt: 'desc' },
        take: 500,
        include: {
          lines: true,
          clerk: { select: { id: true, name: true, email: true } }
        }
      });
    },
    declarationsReportData() {
      return database.physicalDonationDeclaration.findMany({
        orderBy: { createdAt: 'desc' },
        take: 500,
        include: {
          rejectedBy: { select: { id: true, name: true, email: true } }
        }
      });
    },
    inventoryReportData() {
      return database.inventoryBatch.findMany({
        orderBy: { createdAt: 'desc' },
        take: 500,
        include: {
          item: { include: { category: { select: { name: true } } } }
        }
      });
    },
    collectionsReportData() {
      return database.goodsCollection.findMany({
        orderBy: { createdAt: 'desc' },
        take: 500,
        include: {
          student: { select: { fullName: true, registrationNumber: true } },
          lines: { include: { item: { select: { name: true, unit: true } } } }
        }
      });
    }
  };
}

export const clerkOverviewRepository = createClerkOverviewRepository();
