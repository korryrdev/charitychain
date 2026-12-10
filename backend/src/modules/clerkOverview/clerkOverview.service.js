import { PERMISSIONS } from '../../constants/permissions.js';
import { blockchainConfig as defaultBlockchainConfig } from '../../config/blockchain.js';
import { clerkOverviewRepository } from './clerkOverview.repository.js';
import { buildClerkReportExport } from './clerkReportExport.service.js';

import { EXPIRY_WINDOW_DAYS, LOW_STOCK_UNITS } from '../inventory/inventory.thresholds.js';

export { EXPIRY_WINDOW_DAYS, LOW_STOCK_UNITS };
const REJECTED_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;
const EAST_AFRICA_OFFSET_MS = 3 * 3_600_000; // Kenya is UTC+3 with no daylight saving.
const LIST_LIMIT = 5;

/** Midnight in Kenya, as a UTC instant, so "today" matches what the clerk sees on the wall clock. */
export function startOfKenyaDay(now) {
  return new Date(Math.floor((now.getTime() + EAST_AFRICA_OFFSET_MS) / DAY_MS) * DAY_MS - EAST_AFRICA_OFFSET_MS);
}

const countFor = (rows, ...statuses) =>
  rows.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + row._count._all, 0);

const can = (auth, ...permissions) => permissions.some((permission) => auth.permissions?.includes(permission));

export function createClerkOverviewService(
  repository = clerkOverviewRepository,
  clock = () => new Date(),
  blockchainConfig = defaultBlockchainConfig
) {
  async function receipts(now, auth) {
    const canInspect = can(auth, PERMISSIONS.PHYSICAL_DONATION_INSPECT) && Boolean(auth.user?.id);
    const [byStatus, inspectableByOthers, recordedToday, rejectedRecently, recent] = await Promise.all([
      repository.receiptStatusCounts(),
      canInspect ? repository.confirmedReceiptsRecordedByOthers(auth.user.id) : null,
      repository.receiptsCreatedSince(startOfKenyaDay(now)),
      repository.receiptsRejectedSince(new Date(now.getTime() - REJECTED_WINDOW_DAYS * DAY_MS)),
      repository.recentReceipts(LIST_LIMIT)
    ]);
    const confirmed = countFor(byStatus, 'CONFIRMED', 'INSPECTION');
    return {
      awaitingDonorConfirmation: countFor(byStatus, 'AWAITING_DONOR_CONFIRMATION'),
      // The recording clerk may not inspect their own receipt, so inspectors see only what they can act on.
      readyForInspection: inspectableByOthers ?? confirmed,
      awaitingAnotherInspector: inspectableByOthers === null ? 0 : confirmed - inspectableByOthers,
      depositPending: countFor(byStatus, 'DEPOSIT_PENDING'),
      rejectedRecently,
      recordedToday,
      recent: recent.map((row) => ({
        id: row.id,
        donorName: row.donorName,
        kind: row.kind,
        status: row.status,
        createdAt: row.createdAt,
        lineCount: row.lines.length
      }))
    };
  }

  async function inventory(now) {
    const until = new Date(now.getTime() + EXPIRY_WINDOW_DAYS * DAY_MS);
    const [totals, byItem, expiringCount, expiring] = await Promise.all([
      repository.stockTotals(),
      repository.stockByItem(),
      repository.countExpiring(now, until),
      repository.expiringBatches(now, until, LIST_LIMIT)
    ]);
    const lowest = byItem
      .map((row) => ({ itemId: row.itemId, available: row._sum.availableQuantity ?? 0 }))
      .filter((row) => row.available <= LOW_STOCK_UNITS)
      .sort((a, b) => a.available - b.available);
    const names = lowest.length ? await repository.itemsByIds(lowest.slice(0, LIST_LIMIT).map((row) => row.itemId)) : [];
    const byId = new Map(names.map((item) => [item.id, item]));
    return {
      availableUnits: totals._sum.availableQuantity ?? 0,
      reservedUnits: totals._sum.reservedQuantity ?? 0,
      activeBatches: totals._count._all,
      expiringSoon: expiringCount,
      lowStockItems: lowest.length,
      lowStock: lowest.slice(0, LIST_LIMIT).map((row) => ({
        itemId: row.itemId,
        name: byId.get(row.itemId)?.name ?? 'Unknown item',
        unit: byId.get(row.itemId)?.unit ?? '',
        available: row.available
      })),
      expiring: expiring.map((batch) => ({
        batchId: batch.id,
        itemName: batch.item.name,
        unit: batch.item.unit,
        quantity: batch.availableQuantity + batch.reservedQuantity,
        expiresAt: batch.expiresAt
      }))
    };
  }

  async function collections(now) {
    const [byStatus, releasedToday] = await Promise.all([
      repository.collectionStatusCounts(),
      repository.collectionsReleasedSince(startOfKenyaDay(now))
    ]);
    return {
      awaitingRelease: countFor(byStatus, 'CONFIRMED'),
      awaitingStudentConfirmation: countFor(byStatus, 'PENDING_CONFIRMATION'),
      releasedToday
    };
  }

  async function blockchain() {
    const [anchorRows, outboxRows, latest] = await Promise.all([
      typeof repository.blockchainAnchorCounts === 'function' ? repository.blockchainAnchorCounts() : [],
      typeof repository.outboxEventCounts === 'function' ? repository.outboxEventCounts() : [],
      typeof repository.latestBlockchainAnchor === 'function' ? repository.latestBlockchainAnchor() : null
    ]);
    const countStatus = (rows, status) => rows.find((row) => row.status === status)?._count?._all ?? 0;
    const contracts = blockchainConfig?.contracts ?? {};
    return {
      enabled: Boolean(blockchainConfig?.enabled),
      network: blockchainConfig?.network ?? 'localhost',
      contractsConfigured: Boolean(contracts.donationLedger || contracts.evidenceRegistry),
      confirmedAnchors: countStatus(anchorRows, 'CONFIRMED'),
      pendingAnchors: countStatus(anchorRows, 'QUEUED') + countStatus(anchorRows, 'SUBMITTED'),
      failedAnchors: countStatus(anchorRows, 'FAILED'),
      queuedOutbox: countStatus(outboxRows, 'PENDING') + countStatus(outboxRows, 'PROCESSING'),
      publishedOutbox: countStatus(outboxRows, 'PUBLISHED'),
      failedOutbox: countStatus(outboxRows, 'FAILED'),
      latestAnchor: latest
        ? {
            id: latest.id,
            subjectKey: latest.subjectKey,
            status: latest.status,
            transactionHash: latest.transactionHash,
            blockNumber:
              latest.blockNumber !== null && latest.blockNumber !== undefined
                ? latest.blockNumber.toString()
                : null,
            anchoredAt: (latest.confirmedAt ?? latest.submittedAt ?? latest.createdAt).toISOString()
          }
        : null
    };
  }

  return {
    // Each section is only computed, and only returned, when the caller holds a permission that
    // already lets them act on it; the rest come back null so the page can hide them.
    async getOverview(auth) {
      const now = clock();
      const canReceipts = can(
        auth,
        PERMISSIONS.PHYSICAL_DONATION_RECORD,
        PERMISSIONS.PHYSICAL_DONATION_INSPECT,
        PERMISSIONS.CONFIRMATION_MANAGE
      );
      const [receiptsSection, inventorySection, collectionsSection, blockchainSection, declarationsSection] = await Promise.all([
        canReceipts ? receipts(now, auth) : null,
        can(auth, PERMISSIONS.INVENTORY_READ, PERMISSIONS.INVENTORY_MANAGE) ? inventory(now) : null,
        can(auth, PERMISSIONS.GOODS_COLLECTION_RECORD, PERMISSIONS.GOODS_COLLECTION_RELEASE) ? collections(now) : null,
        blockchain(),
        canReceipts && typeof repository.declarationCounts === 'function'
          ? repository.declarationCounts(now, startOfKenyaDay(now))
          : null
      ]);
      return {
        generatedAt: now,
        thresholds: { lowStockUnits: LOW_STOCK_UNITS, expiryWindowDays: EXPIRY_WINDOW_DAYS, rejectedWindowDays: REJECTED_WINDOW_DAYS },
        receipts: receiptsSection,
        inventory: inventorySection,
        collections: collectionsSection,
        declarations: declarationsSection,
        blockchain: blockchainSection
      };
    },
    async downloadReport(auth, { reportType, format = 'pdf' }) {
      const normalized = String(reportType || '').trim().toLowerCase();
      let data = [];
      if (normalized === 'intake') {
        data = await repository.intakeReportData();
      } else if (normalized === 'declarations') {
        data = await repository.declarationsReportData();
      } else if (normalized === 'inventory') {
        data = await repository.inventoryReportData();
      } else if (normalized === 'collections') {
        data = await repository.collectionsReportData();
      }
      return buildClerkReportExport({
        reportType: normalized,
        format,
        data,
        actorName: auth?.user?.name || auth?.user?.email || 'Clerk'
      });
    }
  };
}

export const clerkOverviewService = createClerkOverviewService();
