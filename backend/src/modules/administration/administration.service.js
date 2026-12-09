import { databaseHealth } from '@charitychain/database';
import { integrationsConfig } from '../../config/integrations.js';
import { buildAdminReportExport } from './adminReportExport.service.js';
import { administrationRepository } from './administration.repository.js';

const CONFIRMED_MONEY_STATUSES = new Set(['CONFIRMED', 'RECONCILED']);
const PENDING_MONEY_STATUSES = new Set(['CREATED', 'PAYMENT_REQUESTED', 'PROVIDER_PENDING']);
const CONFIRMED_PHYSICAL_STATUSES = new Set([
  'CONFIRMED',
  'ACCEPTED',
  'DEPOSIT_PENDING',
  'DEPOSIT_MATCHED',
  'RECONCILED',
]);
const PENDING_PHYSICAL_STATUSES = new Set(['DRAFT', 'AWAITING_DONOR_CONFIRMATION', 'INSPECTION']);
const COMMITTED_APPLICATION_STATUSES = new Set(['APPROVED', 'DISBURSEMENT_PENDING']);
const INACTIVE_APPLICATION_STATUSES = new Set(['DRAFT', 'REJECTED', 'DECLINED', 'CANCELLED']);

function toNum(value) {
  if (value === null || value === undefined) return 0;
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function summarizeLines(lines = []) {
  return lines
    .map((line) => {
      const qty = line.acceptedQuantity ?? line.quantity ?? 0;
      const unit = line.unit || 'unit';
      return `${qty} ${unit} ${line.itemName}`;
    })
    .join(', ');
}

function buildActivityLedger(raw) {
  const moneyDonations = raw.moneyDonations ?? [];
  const physicalDonations = raw.physicalDonations ?? [];
  const disbursements = raw.disbursements ?? [];
  const applications = raw.applications ?? [];
  const inventoryBatches = raw.inventoryBatches ?? [];
  const goodsCollections = raw.goodsCollections ?? [];
  const stockMovements = raw.stockMovements ?? [];

  // 1. Money donations in (online M-Pesa/bank/card + physical cash desk donations)
  const moneyIn = moneyDonations.map((entry) => ({
    id: entry.id,
    source: 'ONLINE',
    reference: `MNY-${entry.id.slice(0, 8).toUpperCase()}`,
    trackingId: entry.trackingId ?? null,
    providerReceipt: entry.providerReceipt ?? null,
    donorKey: entry.donorProfileId ?? entry.donorProfile?.user?.email ?? entry.id,
    donorName: entry.donorProfile?.user?.name || entry.donorProfile?.publicAlias || 'Donor',
    donorEmail: entry.donorProfile?.user?.email ?? null,
    donorAlias: entry.donorProfile?.publicAlias ?? null,
    privacyMode: entry.donorProfile?.displayNameMode ?? 'ALIAS',
    amount: toNum(entry.amount),
    currency: entry.currency || 'KES',
    channel: entry.channel,
    purpose: entry.purpose || 'UNRESTRICTED',
    status: entry.status,
    failureReason: entry.failureReason ?? null,
    confirmedAt: toIso(entry.confirmedAt ?? entry.reconciledAt),
    createdAt: toIso(entry.createdAt),
  }));

  for (const donation of physicalDonations) {
    const cashLines = (donation.lines ?? []).filter((line) => line.lineType === 'CASH');
    if (cashLines.length === 0) continue;
    const amount = cashLines.reduce((sum, line) => sum + toNum(line.declaredValue), 0);
    moneyIn.push({
      id: `${donation.id}-cash`,
      source: 'PHYSICAL_CASH',
      reference: `PHY-${donation.id.slice(0, 8).toUpperCase()}`,
      trackingId: null,
      providerReceipt: null,
      donorKey: donation.donorProfileId ?? donation.donorName,
      donorName: donation.donorProfile?.user?.name || donation.donorName || 'Walk-in donor',
      donorEmail: donation.donorProfile?.user?.email ?? null,
      donorAlias: donation.donorProfile?.publicAlias ?? null,
      privacyMode: donation.donorProfile?.displayNameMode ?? 'REAL_NAME',
      amount,
      currency: 'KES',
      channel: 'PHYSICAL_CASH',
      purpose: 'UNRESTRICTED',
      status: donation.status,
      failureReason: null,
      confirmedAt: toIso(donation.confirmedAt),
      createdAt: toIso(donation.createdAt),
    });
  }

  moneyIn.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  // 2. Funds flowing out (disbursements + student applications)
  const disbursementRows = disbursements.map((entry) => ({
    id: entry.id,
    applicationReference: entry.application?.reference ?? '—',
    applicationType: entry.application?.type ?? entry.type,
    semester: entry.application?.semester?.name || entry.application?.semester?.code || '—',
    studentId: entry.application?.studentId ?? null,
    studentName: entry.application?.student?.fullName ?? 'Unknown student',
    registrationNumber: entry.application?.student?.registrationNumber ?? '—',
    programme: entry.application?.student?.programme ?? '—',
    amount: toNum(entry.amount),
    currency: entry.currency || 'KES',
    type: entry.type,
    status: entry.status,
    provider: entry.provider || 'MPESA',
    destination: entry.destination,
    destinationReference: entry.destinationReference,
    providerTransactionId: entry.providerTransactionId ?? null,
    failureMessage: entry.failureMessage ?? null,
    initiatedAt: toIso(entry.initiatedAt),
    completedAt: toIso(entry.completedAt),
    createdAt: toIso(entry.createdAt),
  }));

  const applicationRows = applications.map((entry) => ({
    id: entry.id,
    reference: entry.reference,
    studentId: entry.studentId,
    studentName: entry.student?.fullName ?? 'Unknown student',
    registrationNumber: entry.student?.registrationNumber ?? '—',
    programme: entry.student?.programme ?? '—',
    semester: entry.semester?.name || entry.semester?.code || '—',
    type: entry.type,
    requestedAmount: toNum(entry.requestedAmount),
    requestedItems: Array.isArray(entry.requestedItems) ? entry.requestedItems : [],
    currency: entry.currency || 'KES',
    status: entry.status,
    reason: entry.reason,
    disbursementStatus: entry.disbursement?.status ?? null,
    disbursementAmount: entry.disbursement ? toNum(entry.disbursement.amount) : null,
    submittedAt: toIso(entry.submittedAt),
    createdAt: toIso(entry.createdAt),
  }));

  // 3. Goods donated in
  const goodsIn = physicalDonations
    .map((donation) => {
      const goodsLines = (donation.lines ?? []).filter((line) => line.lineType === 'GOODS');
      if (goodsLines.length === 0) return null;
      const totalUnits = goodsLines.reduce((sum, line) => sum + (line.acceptedQuantity ?? line.quantity ?? 0), 0);
      return {
        id: donation.id,
        reference: `PHY-${donation.id.slice(0, 8).toUpperCase()}`,
        kind: donation.kind,
        status: donation.status,
        donorKey: donation.donorProfileId ?? donation.donorName,
        donorName: donation.donorProfile?.user?.name || donation.donorName || 'Walk-in donor',
        donorEmail: donation.donorProfile?.user?.email ?? null,
        donorAlias: donation.donorProfile?.publicAlias ?? null,
        privacyMode: donation.donorProfile?.displayNameMode ?? 'REAL_NAME',
        recordedBy: donation.clerk?.name ?? 'Desk clerk',
        itemsSummary: summarizeLines(goodsLines),
        totalUnits,
        lines: goodsLines.map((line) => ({
          id: line.id,
          itemName: line.itemName,
          quantity: line.quantity,
          acceptedQuantity: line.acceptedQuantity,
          unit: line.unit,
          inspectionStatus: line.inspectionStatus,
        })),
        confirmedAt: toIso(donation.confirmedAt),
        inspectedAt: toIso(donation.inspectedAt),
        createdAt: toIso(donation.createdAt),
      };
    })
    .filter(Boolean);

  // 4. Goods in the store (per-item summary + batch traceability)
  const batches = inventoryBatches.map((batch) => ({
    id: batch.id,
    batchNumber: batch.batchNumber,
    itemId: batch.item?.id ?? batch.itemId,
    itemName: batch.item?.name ?? 'Unknown item',
    sku: batch.item?.sku ?? '',
    unit: batch.item?.unit ?? 'unit',
    categoryCode: batch.item?.category?.code ?? 'UNCATEGORISED',
    categoryName: batch.item?.category?.name ?? 'Uncategorised',
    locationCode: batch.location?.code ?? 'MAIN',
    locationName: batch.location?.name ?? 'Main store',
    donorName: batch.sourcePhysicalDonationLine?.donation?.donorName ?? 'Direct receipt',
    sourceDonationRef: batch.sourcePhysicalDonationLine?.donation?.id
      ? `PHY-${batch.sourcePhysicalDonationLine.donation.id.slice(0, 8).toUpperCase()}`
      : null,
    receivedQuantity: batch.receivedQuantity,
    availableQuantity: batch.availableQuantity,
    reservedQuantity: batch.reservedQuantity,
    issuedQuantity: batch.issuedQuantity,
    damagedQuantity: batch.damagedQuantity,
    status: batch.status,
    expiresAt: toIso(batch.expiresAt),
    receivedAt: toIso(batch.receivedAt),
  }));

  const storeByItemMap = new Map();
  for (const batch of batches) {
    const existing = storeByItemMap.get(batch.itemId);
    if (existing) {
      existing.receivedQuantity += batch.receivedQuantity;
      existing.availableQuantity += batch.availableQuantity;
      existing.reservedQuantity += batch.reservedQuantity;
      existing.issuedQuantity += batch.issuedQuantity;
      existing.damagedQuantity += batch.damagedQuantity;
      existing.batchCount += 1;
      if (!existing.locations.includes(batch.locationName)) existing.locations.push(batch.locationName);
    } else {
      storeByItemMap.set(batch.itemId, {
        itemId: batch.itemId,
        itemName: batch.itemName,
        sku: batch.sku,
        unit: batch.unit,
        categoryCode: batch.categoryCode,
        categoryName: batch.categoryName,
        receivedQuantity: batch.receivedQuantity,
        availableQuantity: batch.availableQuantity,
        reservedQuantity: batch.reservedQuantity,
        issuedQuantity: batch.issuedQuantity,
        damagedQuantity: batch.damagedQuantity,
        batchCount: 1,
        locations: [batch.locationName],
      });
    }
  }
  const storeByItem = Array.from(storeByItemMap.values()).sort((a, b) =>
    a.itemName.localeCompare(b.itemName)
  );

  // 5. Goods given out to students (GoodsCollection)
  const goodsOut = goodsCollections.map((collection) => {
    const lines = (collection.lines ?? []).map((line) => ({
      id: line.id,
      itemName: line.itemName,
      categoryCode: line.categoryCode,
      unit: line.unit,
      quantity: line.quantity,
      batchNumber: line.batch?.batchNumber ?? '—',
    }));
    return {
      id: collection.id,
      reference: collection.reference,
      status: collection.status,
      studentId: collection.studentId,
      studentName: collection.student?.fullName ?? 'Unknown student',
      registrationNumber: collection.student?.registrationNumber ?? '—',
      programme: collection.student?.programme ?? '—',
      semester: collection.semester?.name || collection.semester?.code || '—',
      recordedBy: collection.clerk?.name ?? 'Desk clerk',
      releasedBy: collection.releasedBy?.name ?? null,
      itemsSummary: summarizeLines(lines),
      totalUnits: lines.reduce((sum, line) => sum + line.quantity, 0),
      lines,
      reservedAt: toIso(collection.reservedAt),
      confirmedAt: toIso(collection.confirmedAt),
      releasedAt: toIso(collection.releasedAt),
      createdAt: toIso(collection.createdAt),
    };
  });

  // 6. Stock movements
  const movements = stockMovements.map((move) => ({
    id: move.id,
    type: move.type,
    quantity: move.quantity,
    availableAfter: move.availableAfter,
    reservedAfter: move.reservedAfter,
    batchNumber: move.batch?.batchNumber ?? '—',
    itemName: move.batch?.item?.name ?? 'Unknown item',
    unit: move.batch?.item?.unit ?? 'unit',
    locationName: move.batch?.location?.name ?? 'Main store',
    referenceType: move.referenceType,
    referenceId: move.referenceId,
    reason: move.reason ?? null,
    createdAt: toIso(move.createdAt),
  }));

  // 7. Donor contribution summary (who donated & how much)
  const donorMap = new Map();
  const ensureDonor = (key, meta) => {
    const existing = donorMap.get(key);
    if (existing) {
      if (!existing.donorEmail && meta.donorEmail) existing.donorEmail = meta.donorEmail;
      if (!existing.donorAlias && meta.donorAlias) existing.donorAlias = meta.donorAlias;
      return existing;
    }
    const created = {
      donorKey: key,
      donorName: meta.donorName,
      donorEmail: meta.donorEmail ?? null,
      donorAlias: meta.donorAlias ?? null,
      privacyMode: meta.privacyMode ?? 'ALIAS',
      confirmedMoneyTotal: 0,
      confirmedMoneyCount: 0,
      confirmedGoodsDonations: 0,
      confirmedGoodsUnits: 0,
      lastContributionAt: null,
    };
    donorMap.set(key, created);
    return created;
  };
  const touchDate = (record, iso) => {
    if (!iso) return;
    if (!record.lastContributionAt || new Date(iso).getTime() > new Date(record.lastContributionAt).getTime()) {
      record.lastContributionAt = iso;
    }
  };

  for (const row of moneyIn) {
    const isConfirmed =
      row.source === 'ONLINE'
        ? CONFIRMED_MONEY_STATUSES.has(row.status)
        : CONFIRMED_PHYSICAL_STATUSES.has(row.status);
    if (!isConfirmed) continue;
    const entry = ensureDonor(row.donorKey, row);
    entry.confirmedMoneyTotal += row.amount;
    entry.confirmedMoneyCount += 1;
    touchDate(entry, row.confirmedAt ?? row.createdAt);
  }
  for (const row of goodsIn) {
    if (!CONFIRMED_PHYSICAL_STATUSES.has(row.status)) continue;
    const entry = ensureDonor(row.donorKey, row);
    entry.confirmedGoodsDonations += 1;
    entry.confirmedGoodsUnits += row.totalUnits;
    touchDate(entry, row.confirmedAt ?? row.createdAt);
  }
  const donorSummaries = Array.from(donorMap.values()).sort(
    (a, b) =>
      b.confirmedMoneyTotal - a.confirmedMoneyTotal ||
      b.confirmedGoodsUnits - a.confirmedGoodsUnits ||
      a.donorName.localeCompare(b.donorName)
  );

  // 8. Summary metrics
  const confirmedMoneyRows = moneyIn.filter((row) =>
    row.source === 'ONLINE'
      ? CONFIRMED_MONEY_STATUSES.has(row.status)
      : CONFIRMED_PHYSICAL_STATUSES.has(row.status)
  );
  const totalMoneyReceived = confirmedMoneyRows.reduce((sum, row) => sum + row.amount, 0);
  const pendingMoneyCount = moneyIn.filter((row) =>
    row.source === 'ONLINE' ? PENDING_MONEY_STATUSES.has(row.status) : PENDING_PHYSICAL_STATUSES.has(row.status)
  ).length;
  const failedMoneyCount = moneyIn.filter((row) => ['FAILED', 'REVERSED', 'REJECTED', 'DECLINED'].includes(row.status)).length;
  const uniqueMoneyDonors = new Set(confirmedMoneyRows.map((row) => row.donorKey)).size;

  const succeededDisbursements = disbursementRows.filter((row) => row.status === 'SUCCEEDED');
  const totalFundsDisbursed = succeededDisbursements.reduce((sum, row) => sum + row.amount, 0);
  const pendingDisbursementCount = disbursementRows.filter((row) => ['CREATED', 'PROCESSING'].includes(row.status)).length;
  const failedDisbursementCount = disbursementRows.filter((row) => ['FAILED', 'REVERSED'].includes(row.status)).length;
  const studentsFundedCount = new Set(succeededDisbursements.map((row) => row.studentId).filter(Boolean)).size;
  const committedApplicationsAmount = applicationRows
    .filter((row) => COMMITTED_APPLICATION_STATUSES.has(row.status))
    .reduce((sum, row) => sum + row.requestedAmount, 0);
  const activeApplicationsCount = applicationRows.filter(
    (row) => !INACTIVE_APPLICATION_STATUSES.has(row.status)
  ).length;

  const storeAvailableUnits = batches.reduce((sum, batch) => sum + batch.availableQuantity, 0);
  const storeReservedUnits = batches.reduce((sum, batch) => sum + batch.reservedQuantity, 0);
  const storeIssuedUnits = batches.reduce((sum, batch) => sum + batch.issuedQuantity, 0);
  const storeReceivedUnits = batches.reduce((sum, batch) => sum + batch.receivedQuantity, 0);
  const storeDamagedUnits = batches.reduce((sum, batch) => sum + batch.damagedQuantity, 0);

  const goodsDonationsConfirmedCount = goodsIn.filter((row) => CONFIRMED_PHYSICAL_STATUSES.has(row.status)).length;
  const goodsDonationsPendingCount = goodsIn.filter((row) => PENDING_PHYSICAL_STATUSES.has(row.status)).length;
  const releasedCollections = goodsOut.filter((row) => row.status === 'RELEASED');
  const goodsPendingCollectionsCount = goodsOut.filter((row) =>
    ['PENDING_CONFIRMATION', 'CONFIRMED'].includes(row.status)
  ).length;
  const studentsIssuedGoodsCount = new Set(releasedCollections.map((row) => row.studentId).filter(Boolean)).size;

  // 9. Unified activity timeline (newest first)
  const timeline = [
    ...moneyIn.map((row) => ({
      id: `money-${row.id}`,
      category: 'MONEY_IN',
      direction: 'IN',
      title: `KES ${row.amount.toLocaleString()} received via ${row.channel.replaceAll('_', ' ')}`,
      actor: row.donorName,
      counterparty: 'Central charity pool',
      reference: row.reference,
      status: row.status,
      timestamp: row.confirmedAt ?? row.createdAt,
    })),
    ...disbursementRows.map((row) => ({
      id: `disb-${row.id}`,
      category: 'MONEY_OUT',
      direction: 'OUT',
      title: `KES ${row.amount.toLocaleString()} ${row.applicationType.toLowerCase()} disbursement`,
      actor: 'CharityChain Finance',
      counterparty: `${row.studentName} (${row.registrationNumber})`,
      reference: row.applicationReference,
      status: row.status,
      timestamp: row.completedAt ?? row.initiatedAt ?? row.createdAt,
    })),
    ...applicationRows.map((row) => {
      const goodsSummary = Array.isArray(row.requestedItems) && row.requestedItems.length > 0
        ? row.requestedItems
            .map((item) => `${item.quantity ?? 1} ${item.unit ?? 'unit'} ${item.itemName ?? 'item'}`)
            .join(', ')
        : 'Physical goods';
      return {
        id: `app-${row.id}`,
        category: 'APPLICATION',
        direction: 'OUT',
        title:
          row.type === 'GOODS'
            ? `Physical goods request: ${goodsSummary}`
            : `KES ${row.requestedAmount.toLocaleString()} ${row.type.toLowerCase()} assistance request`,
        actor: `${row.studentName} (${row.registrationNumber})`,
        counterparty: row.semester,
        reference: row.reference,
        status: row.status,
        timestamp: row.submittedAt ?? row.createdAt,
      };
    }),
    ...goodsIn.map((row) => ({
      id: `goods-in-${row.id}`,
      category: 'GOODS_IN',
      direction: 'IN',
      title: row.itemsSummary || `${row.totalUnits} goods units donated`,
      actor: row.donorName,
      counterparty: `Recorded by ${row.recordedBy}`,
      reference: row.reference,
      status: row.status,
      timestamp: row.confirmedAt ?? row.createdAt,
    })),
    ...goodsOut.map((row) => ({
      id: `goods-out-${row.id}`,
      category: 'GOODS_OUT',
      direction: 'OUT',
      title: row.itemsSummary || `${row.totalUnits} goods units issued`,
      actor: row.releasedBy || row.recordedBy,
      counterparty: `${row.studentName} (${row.registrationNumber})`,
      reference: row.reference,
      status: row.status,
      timestamp: row.releasedAt ?? row.confirmedAt ?? row.reservedAt ?? row.createdAt,
    })),
  ]
    .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
    .slice(0, 80);

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      totalMoneyReceived,
      confirmedMoneyCount: confirmedMoneyRows.length,
      pendingMoneyCount,
      failedMoneyCount,
      uniqueMoneyDonors,
      totalFundsDisbursed,
      succeededDisbursementCount: succeededDisbursements.length,
      pendingDisbursementCount,
      failedDisbursementCount,
      committedApplicationsAmount,
      activeApplicationsCount,
      studentsFundedCount,
      netPoolBalance: totalMoneyReceived - totalFundsDisbursed,
      storeAvailableUnits,
      storeReservedUnits,
      storeIssuedUnits,
      storeReceivedUnits,
      storeDamagedUnits,
      storeBatchCount: batches.length,
      storeDistinctItems: storeByItem.length,
      goodsDonationsConfirmedCount,
      goodsDonationsPendingCount,
      goodsIssuedCollectionsCount: releasedCollections.length,
      goodsPendingCollectionsCount,
      studentsIssuedGoodsCount,
    },
    moneyIn,
    moneyOut: {
      disbursements: disbursementRows,
      applications: applicationRows,
    },
    goodsIn,
    storeStock: {
      byItem: storeByItem,
      batches,
      movements,
    },
    goodsOut,
    donorSummaries,
    timeline,
  };
}

export function createAdministrationService(
  repository = administrationRepository,
  config = integrationsConfig,
  checkDb = databaseHealth
) {
  return {
    overview: () => repository.overview(),
    async activityLedger() {
      const raw = await repository.activityLedgerData();
      return buildActivityLedger(raw);
    },
    async exportReport(reportType, format = 'pdf') {
      const normalized = String(reportType || '').trim().toLowerCase();
      let data = {};
      if (normalized === 'overview') {
        data = { overview: await repository.overview() };
      } else if (normalized === 'donations') {
        data = await repository.donationsReportData();
      } else if (normalized === 'applications') {
        data = await repository.applicationsReportData();
      } else if (normalized === 'inventory') {
        data = await repository.inventoryReportData();
      }
      return buildAdminReportExport({ reportType: normalized, format, data });
    },
    async integrationsHealth() {
      let dbOk = false;
      try {
        await checkDb();
        dbOk = true;
      } catch {
        dbOk = false;
      }
      return {
        status: dbOk ? 'ok' : 'degraded',
        service: 'charitychain-api',
        checkedAt: new Date().toISOString(),
        dependencies: {
          database: { status: dbOk ? 'ok' : 'unavailable', label: 'PostgreSQL Ledger' },
          ipfs: { status: config.ipfs.enabled ? 'enabled' : 'disabled', label: 'IPFS Pinning' },
          mpesa: {
            status: config.mpesa.enabled ? 'enabled' : 'disabled',
            mode: config.mpesa.environment ?? 'sandbox',
            label: 'M-Pesa (Daraja)',
          },
          bank: {
            status: config.bank.enabled ? 'enabled' : 'disabled',
            mode: config.bank.provider ?? 'sandbox',
            label: 'Bank Channels',
          },
          sms: {
            status: config.sms.enabled ? 'enabled' : 'disabled',
            mode: config.sms.provider ?? 'sandbox',
            label: 'SMS Gateway',
          },
          chainlink: {
            status: config.chainlink.enabled ? 'enabled' : 'disabled',
            label: 'Blockchain Anchor',
          },
        },
      };
    },
  };
}
export const administrationService = createAdministrationService();
