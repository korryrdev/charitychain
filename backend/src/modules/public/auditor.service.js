'use strict';

import { prisma } from '@charitychain/database';
import { verifyMerkleProof } from '../../utils/merkle.js';
import { dailyDigestService } from '../auditLogs/dailyDigest.service.js';
import { formatYyyyMmDd } from '../../utils/dates.js';
import { blockchainConfig as defaultBlockchainConfig } from '../../config/blockchain.js';
import { fxFeedService as defaultFxFeed } from '../../integrations/chainlink/fxFeed.service.js';
import { createRpcClient } from '../../integrations/blockchain/web3.client.js';
import { lotsService } from '../lots/lots.service.js';
import {
  getIntegrityMonitor,
  getPeriodAnchor
} from '../../integrations/blockchain/contractRegistry.js';

export function createAuditorService({
  database = prisma,
  digest = null,
  blockchain = defaultBlockchainConfig,
  fxFeed = defaultFxFeed,
  web3Factory = (rpcUrl) => createRpcClient(rpcUrl),
  periodAnchorFactory = getPeriodAnchor,
  integrityMonitorFactory = getIntegrityMonitor
} = {}) {
  const normalizeHash = (value) =>
    typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null;

  const isZeroBytes32 = (value) =>
    !value || /^0x0{64}$/i.test(String(value).trim());

  async function readAnchorTelemetry() {
    const counts = { queued: 0, submitted: 0, confirmed: 0, failed: 0, total: 0 };
    let recentFailed = [];
    let latestConfirmed = null;

    if (typeof database?.blockchainAnchor?.groupBy === 'function') {
      const grouped = await database.blockchainAnchor.groupBy({
        by: ['status'],
        _count: { _all: true }
      });
      for (const row of grouped) {
        const key = String(row.status || '').toLowerCase();
        const count = Number(row._count?._all ?? 0);
        if (key in counts) counts[key] = count;
        counts.total += count;
      }
    }

    if (typeof database?.blockchainAnchor?.findMany === 'function') {
      const failedRows = await database.blockchainAnchor.findMany({
        where: { status: 'FAILED' },
        orderBy: [{ failedAt: 'desc' }, { updatedAt: 'desc' }],
        take: 5,
        select: {
          id: true,
          reference: true,
          subjectKey: true,
          commitment: true,
          lastError: true,
          failedAt: true,
          transactionHash: true
        }
      });
      recentFailed = failedRows.map((row) => ({
        ...row,
        failedAt: row.failedAt ? new Date(row.failedAt).toISOString() : null
      }));
    }

    if (typeof database?.blockchainAnchor?.findFirst === 'function') {
      const latest = await database.blockchainAnchor.findFirst({
        where: { status: 'CONFIRMED' },
        orderBy: [{ confirmedAt: 'desc' }, { updatedAt: 'desc' }],
        select: {
          reference: true,
          commitment: true,
          transactionHash: true,
          blockNumber: true,
          confirmedAt: true
        }
      });
      if (latest) {
        latestConfirmed = {
          reference: latest.reference,
          commitment: latest.commitment,
          transactionHash: latest.transactionHash,
          blockNumber: latest.blockNumber != null ? latest.blockNumber.toString() : null,
          confirmedAt: latest.confirmedAt ? new Date(latest.confirmedAt).toISOString() : null
        };
      }
    }

    return { counts, recentFailed, latestConfirmed };
  }

  async function readLiveBalances() {
    let money = null;
    let goods = null;
    try {
      money = await lotsService.getPoolBalanceSummary(database);
    } catch {
      money = null;
    }

    if (typeof database?.inventoryBatch?.aggregate === 'function') {
      try {
        const [totals, batches] = await Promise.all([
          database.inventoryBatch.aggregate({
            _sum: {
              receivedQuantity: true,
              availableQuantity: true,
              reservedQuantity: true,
              issuedQuantity: true
            },
            _count: { _all: true }
          }),
          typeof database.inventoryBatch.findMany === 'function'
            ? database.inventoryBatch.findMany({
                orderBy: [{ updatedAt: 'desc' }],
                take: 12,
                select: {
                  id: true,
                  batchNumber: true,
                  status: true,
                  receivedQuantity: true,
                  availableQuantity: true,
                  reservedQuantity: true,
                  issuedQuantity: true,
                  item: { select: { name: true, unit: true } }
                }
              })
            : []
        ]);
        goods = {
          batchCount: Number(totals._count?._all ?? 0),
          receivedUnits: Number(totals._sum?.receivedQuantity ?? 0),
          availableUnits: Number(totals._sum?.availableQuantity ?? 0),
          reservedUnits: Number(totals._sum?.reservedQuantity ?? 0),
          issuedUnits: Number(totals._sum?.issuedQuantity ?? 0),
          batches: (batches ?? []).map((b) => ({
            id: b.id,
            batchNumber: b.batchNumber,
            status: b.status,
            itemName: b.item?.name ?? 'Goods',
            unit: b.item?.unit ?? 'unit',
            receivedQuantity: b.receivedQuantity,
            availableQuantity: b.availableQuantity,
            reservedQuantity: b.reservedQuantity,
            issuedQuantity: b.issuedQuantity
          }))
        };
      } catch {
        goods = null;
      }
    }

    return { money, goods };
  }

  async function readOutboxTelemetry() {
    const outbox = { pending: 0, failed: 0 };
    if (typeof database?.outboxEvent?.groupBy !== 'function') {
      return outbox;
    }
    try {
      const rows = await database.outboxEvent.groupBy({
        by: ['status'],
        _count: { _all: true }
      });
      for (const row of rows) {
        const status = String(row.status || '').toUpperCase();
        const count = Number(row._count?._all ?? 0);
        if (status === 'PENDING' || status === 'PROCESSING') outbox.pending += count;
        if (status === 'FAILED' || status === 'DEAD_LETTER') outbox.failed += count;
      }
    } catch {
      // Optional telemetry on isolated test mocks.
    }
    return outbox;
  }

  function buildDiscrepancies({ enabled, network, onChain, anchors, outbox, automation, checkedAt }) {
    const list = [];

    if (onChain.yesterdayAlertRaised) {
      list.push({
        id: `onchain-alert-${onChain.yesterday}`,
        code: 'ONCHAIN_INTEGRITY_ALERT',
        severity: 'CRITICAL',
        source: 'BLOCKCHAIN',
        title: `IntegrityMonitor raised alert for day ${onChain.yesterday}`,
        summary: `Smart contract IntegrityMonitor flagged an on-chain integrity alert on ${network} for UTC day ${onChain.yesterday}.`,
        detectedAt: checkedAt
      });
    }

    if (onChain.todayAlertRaised) {
      list.push({
        id: `onchain-alert-${onChain.today}`,
        code: 'ONCHAIN_INTEGRITY_ALERT',
        severity: 'CRITICAL',
        source: 'BLOCKCHAIN',
        title: `IntegrityMonitor raised alert for today (${onChain.today})`,
        summary: `Smart contract IntegrityMonitor flagged an active on-chain integrity alert on ${network} for UTC day ${onChain.today}.`,
        detectedAt: checkedAt
      });
    }

    if (onChain.yesterdayRootMatches === false) {
      list.push({
        id: `root-mismatch-${onChain.yesterday}`,
        code: 'ONCHAIN_ROOT_MISMATCH',
        severity: 'CRITICAL',
        source: 'BLOCKCHAIN',
        title: `Daily Merkle root mismatch for ${onChain.yesterday}`,
        summary: `Local audit digest (${onChain.yesterdayLocalRoot?.slice(0, 14)}…) does not match PeriodAnchor on-chain root (${onChain.yesterdayOnChainRoot?.slice(0, 14)}…).`,
        commitment: onChain.yesterdayOnChainRoot,
        detectedAt: checkedAt
      });
    }

    if (onChain.todayRootMatches === false) {
      list.push({
        id: `root-mismatch-${onChain.today}`,
        code: 'ONCHAIN_ROOT_MISMATCH',
        severity: 'CRITICAL',
        source: 'BLOCKCHAIN',
        title: `Daily Merkle root mismatch for ${onChain.today}`,
        summary: `Local audit digest (${onChain.todayLocalRoot?.slice(0, 14)}…) does not match PeriodAnchor on-chain root (${onChain.todayOnChainRoot?.slice(0, 14)}…).`,
        commitment: onChain.todayOnChainRoot,
        detectedAt: checkedAt
      });
    }

    if (enabled && !onChain.reachable) {
      list.push({
        id: 'rpc-unreachable',
        code: 'BLOCKCHAIN_RPC_UNREACHABLE',
        severity: 'HIGH',
        source: 'BLOCKCHAIN',
        title: `Blockchain RPC unreachable (${network})`,
        summary: onChain.error || `Unable to reach the ${network} EVM node to verify PeriodAnchor and IntegrityMonitor state.`,
        detectedAt: checkedAt
      });
    }

    if (automation?.poolDrift) {
      list.push({
        id: 'ledger-pool-drift',
        code: 'LEDGER_POOL_DRIFT',
        severity: 'CRITICAL',
        source: 'LEDGER',
        title: 'Donation lot balance drift detected',
        summary: 'Sum of remaining KES donation lot balances does not equal total inflow minus total allocations.',
        detectedAt: checkedAt
      });
    }

    for (const failed of anchors.recentFailed) {
      list.push({
        id: `failed-anchor-${failed.id}`,
        code: 'BLOCKCHAIN_ANCHOR_FAILED',
        severity: 'HIGH',
        source: 'BLOCKCHAIN',
        title: `Failed blockchain anchor ${failed.reference}`,
        summary: failed.lastError || `Evidence commitment for ${failed.subjectKey} failed to anchor on ${network}.`,
        commitment: failed.commitment,
        transactionHash: failed.transactionHash,
        detectedAt: failed.failedAt || checkedAt
      });
    }

    if (outbox.failed > 0) {
      list.push({
        id: 'outbox-relay-failed',
        code: 'OUTBOX_RELAY_FAILED',
        severity: 'HIGH',
        source: 'LEDGER',
        title: `${outbox.failed} failed outbox relay event(s)`,
        summary: 'One or more transactional outbox events failed delivery to downstream blockchain/event handlers.',
        detectedAt: checkedAt
      });
    }

    return list;
  }

  return {
    async exportAuditStream({ fromDate, toDate, page = 1, pageSize = 100 } = {}) {
      const where = {
        ...(fromDate || toDate
          ? {
              createdAt: {
                ...(fromDate ? { gte: new Date(fromDate) } : {}),
                ...(toDate ? { lte: new Date(toDate) } : {})
              }
            }
          : {})
      };

      const [items, total] = await database.$transaction([
        database.auditEvent.findMany({
          where,
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: {
            id: true,
            sequence: true,
            hash: true,
            previousHash: true,
            action: true,
            entityType: true,
            entityId: true,
            createdAt: true
          }
        }),
        database.auditEvent.count({ where })
      ]);

      return {
        items,
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize)
      };
    },

    verifyProof({ leaf, proof, root }) {
      if (!leaf || !proof || !root) {
        return { valid: false, reason: 'leaf, proof, and root are required.' };
      }
      try {
        const valid = verifyMerkleProof(leaf, proof, root);
        return { valid };
      } catch (err) {
        return { valid: false, reason: err.message };
      }
    },

    async checkChainlinkAutomation() {
      const todayYyyyMmDd = formatYyyyMmDd(new Date());
      const anchorEvent = await database.outboxEvent.findFirst({
        where: {
          eventName: 'daily_digest.anchored',
          aggregateId: String(todayYyyyMmDd)
        }
      });

      const needsDailyDigest = !anchorEvent;

      const lots = await database.donationLot.findMany({ where: { currency: 'KES' } });
      const totalInflow = lots.reduce((sum, l) => sum + l.totalAmountMinor, 0n);
      const totalRemaining = lots.reduce((sum, l) => sum + l.remainingAmountMinor, 0n);
      const allocations = await database.lotAllocation.findMany({
        where: { lot: { currency: 'KES' } }
      });
      const totalAllocated = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
      const poolDrift = totalRemaining !== totalInflow - totalAllocated;

      const upkeepNeeded = needsDailyDigest || poolDrift;
      const performData = needsDailyDigest
        ? '0x01' + Buffer.from(String(todayYyyyMmDd)).toString('hex')
        : poolDrift
        ? '0x02'
        : '0x00';

      return {
        upkeepNeeded,
        performData,
        details: {
          today: todayYyyyMmDd,
          needsDailyDigest,
          poolDrift
        }
      };
    },

    async getBlockchainStatus() {
      const now = new Date();
      const checkedAt = now.toISOString();
      const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60_000);
      const today = Number(formatYyyyMmDd(now));
      const yesterday = Number(formatYyyyMmDd(yesterdayDate));

      const resolvedDigest = digest ?? dailyDigestService;
      const [fx, anchors, outbox, automation, todayDigest, yesterdayDigest, balances] = await Promise.all([
        fxFeed.listQuotes(),
        readAnchorTelemetry(),
        readOutboxTelemetry(),
        this.checkChainlinkAutomation().catch(() => null),
        typeof resolvedDigest?.computeDigest === 'function'
          ? resolvedDigest.computeDigest(now).catch(() => null)
          : Promise.resolve(null),
        typeof resolvedDigest?.computeDigest === 'function'
          ? resolvedDigest.computeDigest(yesterdayDate).catch(() => null)
          : Promise.resolve(null),
        readLiveBalances()
      ]);

      const enabled = Boolean(blockchain?.enabled);
      const network = blockchain?.network ?? 'localhost';
      const todayLocalRoot = normalizeHash(todayDigest?.merkleRoot);
      const yesterdayLocalRoot = normalizeHash(yesterdayDigest?.merkleRoot);

      const baseOnChain = {
        reachable: false,
        blockNumber: null,
        today,
        yesterday,
        todayAnchored: false,
        yesterdayAnchored: false,
        todayAlertRaised: false,
        yesterdayAlertRaised: false,
        todayOnChainRoot: null,
        yesterdayOnChainRoot: null,
        todayLocalRoot,
        yesterdayLocalRoot,
        todayRootMatches: null,
        yesterdayRootMatches: null
      };

      const buildPayload = (onChain) => {
        const automationSummary = automation?.details
          ? {
              needsDailyDigest: Boolean(automation.details.needsDailyDigest),
              poolDrift: Boolean(automation.details.poolDrift)
            }
          : null;
        return {
          enabled,
          network,
          checkedAt,
          contracts: blockchain?.contracts ?? {},
          fx,
          anchors,
          outbox,
          balances,
          automation: automationSummary,
          onChain,
          discrepancies: buildDiscrepancies({
            enabled,
            network,
            onChain,
            anchors,
            outbox,
            automation: automationSummary,
            checkedAt
          })
        };
      };

      if (!enabled || !blockchain?.rpcUrl) {
        return buildPayload(baseOnChain);
      }

      try {
        const web3 = web3Factory(blockchain.rpcUrl);
        const periodAnchorAddr = blockchain.contracts?.periodAnchor;
        const integrityMonitorAddr = blockchain.contracts?.integrityMonitor;

        let blockNumber = null;
        if (typeof web3?.eth?.getBlockNumber === 'function') {
          try {
            blockNumber = Number(await web3.eth.getBlockNumber());
          } catch {
            blockNumber = null;
          }
        }

        let todayAnchored = false;
        let yesterdayAnchored = false;
        let todayOnChainRoot = null;
        let yesterdayOnChainRoot = null;
        let todayAlertRaised = false;
        let yesterdayAlertRaised = false;

        if (periodAnchorAddr) {
          const periodAnchor = periodAnchorFactory(web3, periodAnchorAddr);
          [todayAnchored, yesterdayAnchored] = await Promise.all([
            Boolean(await periodAnchor.methods.isDayAnchored(today).call()),
            Boolean(await periodAnchor.methods.isDayAnchored(yesterday).call())
          ]);
          if (todayAnchored && periodAnchor.methods.dailyRoot) {
            const rawTodayRoot = await periodAnchor.methods.dailyRoot(today).call();
            todayOnChainRoot = isZeroBytes32(rawTodayRoot) ? null : normalizeHash(rawTodayRoot);
          }
          if (yesterdayAnchored && periodAnchor.methods.dailyRoot) {
            const rawYesterdayRoot = await periodAnchor.methods.dailyRoot(yesterday).call();
            yesterdayOnChainRoot = isZeroBytes32(rawYesterdayRoot)
              ? null
              : normalizeHash(rawYesterdayRoot);
          }
        }

        if (integrityMonitorAddr) {
          const monitor = integrityMonitorFactory(web3, integrityMonitorAddr);
          const [todayAlert, yesterdayAlert] = await Promise.all([
            monitor.methods.dailyAlertRaised(today).call(),
            monitor.methods.dailyAlertRaised(yesterday).call()
          ]);
          todayAlertRaised = Boolean(todayAlert);
          yesterdayAlertRaised = Boolean(yesterdayAlert);
        }

        const todayRootMatches =
          todayAnchored && todayOnChainRoot && todayLocalRoot
            ? todayOnChainRoot === todayLocalRoot
            : null;
        const yesterdayRootMatches =
          yesterdayAnchored && yesterdayOnChainRoot && yesterdayLocalRoot
            ? yesterdayOnChainRoot === yesterdayLocalRoot
            : null;

        return buildPayload({
          reachable: true,
          blockNumber,
          today,
          yesterday,
          todayAnchored,
          yesterdayAnchored,
          todayAlertRaised,
          yesterdayAlertRaised,
          todayOnChainRoot,
          yesterdayOnChainRoot,
          todayLocalRoot,
          yesterdayLocalRoot,
          todayRootMatches,
          yesterdayRootMatches
        });
      } catch (err) {
        return buildPayload({
          ...baseOnChain,
          error: err?.message || 'Unable to query EVM node.'
        });
      }
    }
  };
}

export const auditorService = createAuditorService();

