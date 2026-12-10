import { describe, expect, it, vi } from 'vitest';
import { PERMISSIONS } from '../../src/constants/permissions.js';
import { createForensicAnalyticsService } from '../../src/modules/forensicAnalytics/forensicAnalytics.service.js';
import { createAuditorService } from '../../src/modules/public/auditor.service.js';

const now = new Date('2026-11-10T00:00:00.000Z');
const money = (value) => ({ toString: () => String(value) });
const records = new Map();
let sequence = 0;
const repository = {
  async scanData() {
    return {
      donations: [{ id: 'donation-1', amount: money(1000), currency: 'KES', ageHours: 30 }],
      disbursements: [{ id: 'disbursement-1', amount: money(5000), currency: 'KES', ageHours: 28 }],
      paymentDuplicates: [{ provider: 'MPESA', payloadDigest: 'payment-digest', _count: { payloadDigest: 2 } }],
      disbursementDuplicates: [{ payloadHash: 'payout-digest', _count: { payloadHash: 2 } }],
      failures: [{ recipientHash: 'recipient-hash', _count: { recipientHash: 3 } }],
      batches: [{ id: 'batch-1', receivedQuantity: 10, availableQuantity: 8, reservedQuantity: 3, issuedQuantity: 1 }],
      totals: [{ provider: 'MPESA', _count: { id: 11 }, _sum: { amount: money(120000) } }],
      conflicts: [{ id: 'conflict-1', type: 'PERSONAL_RELATIONSHIP', status: 'DECLARED', applicationId: 'application-1' }],
      clerks: [{ clerkUserId: 'clerk-1', _count: { id: 11 } }]
    };
  },
  async upsert(input) {
    const existing = records.get(input.fingerprint);
    if (existing) { existing.occurrenceCount += 1; existing.lastSeenAt = now; return existing; }
    const item = { ...input, id: `anomaly-${++sequence}`, status: 'DETECTED', occurrenceCount: 1, detectedAt: now, lastSeenAt: now, investigation: null };
    records.set(input.fingerprint, item);
    return item;
  },
  async list() { return [[...records.values()], records.size]; },
  async find(id) { return [...records.values()].find((item) => item.id === id) ?? null; },
  async openInvestigation(anomalyId, openedByUserId) { const anomaly = await this.find(anomalyId); anomaly.status = 'INVESTIGATING'; anomaly.investigation = { id: `investigation-${anomalyId}`, anomalyId, openedByUserId, status: 'OPEN', findings: [] }; return anomaly.investigation; },
  async updateInvestigation(id, data) { const anomaly = [...records.values()].find((item) => item.investigation?.id === id); Object.assign(anomaly.investigation, data); return anomaly.investigation; },
  async updateAnomaly(id, data) { const anomaly = await this.find(id); Object.assign(anomaly, data); return anomaly; }
};
const service = createForensicAnalyticsService({ repository });
const investigator = { user: { id: 'investigator-1' }, permissions: [PERMISSIONS.FORENSICS_INVESTIGATE, PERMISSIONS.FORENSICS_READ] };

describe('Section 25 forensic analytics', () => {
  it('runs every documented deterministic rule and deduplicates repeat scans by fingerprint', async () => {
    await expect(service.scan({ user: {}, permissions: [] }, now)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const first = await service.scan(investigator, now);
    expect(first.detected).toBe(9);
    expect(new Set(first.anomalies.map(({ ruleCode }) => ruleCode))).toEqual(new Set([
      'UNRECONCILED_MONEY', 'DUPLICATE_CALLBACK', 'REPEATED_CONFIRMATION_FAILURE', 'INVENTORY_VARIANCE',
      'DISBURSEMENT_SPIKE', 'APPROVAL_CONFLICT', 'UNUSUAL_CLERK_ACTIVITY'
    ]));
    const repeated = await service.scan(investigator, now);
    expect(repeated.detected).toBe(9);
    expect(records.size).toBe(9);
    expect([...records.values()].every(({ occurrenceCount }) => occurrenceCount === 2)).toBe(true);
  });

  it('restricts investigation access and records findings through a controlled lifecycle', async () => {
    const anomaly = [...records.values()][0];
    await expect(service.openInvestigation({ user: {}, permissions: [] }, anomaly.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await service.openInvestigation(investigator, anomaly.id)).status).toBe('INVESTIGATING');
    const updated = await service.updateInvestigation(investigator, anomaly.id, { finding: 'Evidence reviewed', conclusion: 'Confirmed by investigator', close: true, outcome: 'CONFIRMED' });
    expect(updated).toMatchObject({ status: 'CONFIRMED' });
    expect(updated.investigation.findings).toHaveLength(1);
    expect(updated.investigation.status).toBe('CLOSED');
  });

  it('limits anomaly visibility to the forensic read permission', async () => {
    await expect(service.list({ user: {}, permissions: [] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await service.list(investigator)).total).toBe(9);
  });

  it('correlates blockchain anchors and surfaces live blockchain & audit-chain discrepancies', async () => {
    const repoWithAnchors = {
      ...repository,
      async findAnchorsForAnomalies(items) {
        return items.slice(0, 1).map((item) => ({
          id: 'anchor-1',
          reference: 'ANC-2026-TEST01',
          evidenceId: 'ev-1',
          subjectKey: item.sourceType && item.sourceId ? `${item.sourceType}:${item.sourceId}` : item.sourceId,
          commitment: '0x' + 'a'.repeat(64),
          status: 'CONFIRMED',
          network: 'localhost',
          transactionHash: '0x' + 'b'.repeat(64),
          blockNumber: 42n,
          confirmations: 3,
          lastError: null,
          confirmedAt: now,
          failedAt: null
        }));
      }
    };

    const mockAuditor = {
      async getBlockchainStatus() {
        return {
          enabled: true,
          network: 'localhost',
          checkedAt: now.toISOString(),
          onChain: {
            reachable: true,
            blockNumber: 42,
            yesterday: 20261109,
            yesterdayAnchored: true,
            yesterdayAlertRaised: true,
            yesterdayRootMatches: false
          },
          discrepancies: [
            {
              id: 'onchain-alert-20261109',
              code: 'ONCHAIN_INTEGRITY_ALERT',
              severity: 'CRITICAL',
              source: 'BLOCKCHAIN',
              title: 'IntegrityMonitor raised alert for day 20261109',
              summary: 'Alert flagged on-chain.',
              detectedAt: now.toISOString()
            }
          ]
        };
      }
    };

    const enrichedService = createForensicAnalyticsService({
      repository: repoWithAnchors,
      auditor: mockAuditor,
      auditRepo: { async all() { return [{ sequence: 1n, previousHash: 'wrong' }]; } },
      auditIntegrity: { verify: () => ({ valid: false, failedSequence: '1' }) }
    });

    const listed = await enrichedService.list(investigator);
    expect(listed.items[0].blockchainAnchor).toMatchObject({
      reference: 'ANC-2026-TEST01',
      status: 'CONFIRMED',
      blockNumber: '42'
    });

    const live = await enrichedService.liveStatus(investigator);
    expect(live.auditIntegrity).toMatchObject({ valid: false, failedSequence: '1' });
    expect(live.discrepancies.map((d) => d.code)).toEqual([
      'LOCAL_AUDIT_CHAIN_BROKEN',
      'ONCHAIN_INTEGRITY_ALERT'
    ]);
  });

  it('reconciles on-chain PeriodAnchor root, IntegrityMonitor alerts, anchor telemetry, and pool drift in getBlockchainStatus', async () => {
    const mockDb = {
      blockchainAnchor: {
        groupBy: vi.fn().mockResolvedValue([
          { status: 'CONFIRMED', _count: { _all: 5 } },
          { status: 'FAILED', _count: { _all: 1 } }
        ]),
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'anc-fail-1',
            reference: 'ANC-2026-FAIL01',
            subjectKey: 'MONEY_DONATION:don-1',
            commitment: '0x' + 'f'.repeat(64),
            lastError: 'Gas limit exceeded',
            failedAt: now,
            transactionHash: null
          }
        ]),
        findFirst: vi.fn().mockResolvedValue({
          reference: 'ANC-2026-OK05',
          commitment: '0x' + 'e'.repeat(64),
          transactionHash: '0x' + 'd'.repeat(64),
          blockNumber: 99n,
          confirmedAt: now
        })
      },
      outboxEvent: {
        groupBy: vi.fn().mockResolvedValue([{ status: 'FAILED', _count: { _all: 2 } }]),
        findFirst: vi.fn().mockResolvedValue(null)
      },
      donationLot: {
        findMany: vi.fn().mockResolvedValue([
          { totalAmountMinor: 1000n, remainingAmountMinor: 700n }
        ])
      },
      lotAllocation: {
        findMany: vi.fn().mockResolvedValue([{ amountMinor: 100n }])
      }
    };

    const auditorSvc = createAuditorService({
      database: mockDb,
      digest: {
        computeDigest: vi.fn().mockResolvedValue({ merkleRoot: '0x' + '1'.repeat(64) })
      },
      blockchain: {
        enabled: true,
        network: 'sepolia',
        rpcUrl: 'http://127.0.0.1:8545',
        contracts: { periodAnchor: '0xPeriod', integrityMonitor: '0xMonitor' }
      },
      fxFeed: { listQuotes: vi.fn().mockResolvedValue({ source: 'TEST', rates: { USD: 129 } }) },
      web3Factory: () => ({ eth: { getBlockNumber: vi.fn().mockResolvedValue(555n) } }),
      periodAnchorFactory: () => ({
        methods: {
          isDayAnchored: () => ({ call: vi.fn().mockResolvedValue(true) }),
          dailyRoot: () => ({ call: vi.fn().mockResolvedValue('0x' + '2'.repeat(64)) })
        }
      }),
      integrityMonitorFactory: () => ({
        methods: {
          dailyAlertRaised: () => ({ call: vi.fn().mockResolvedValue(true) })
        }
      })
    });

    const status = await auditorSvc.getBlockchainStatus();
    expect(status.onChain.reachable).toBe(true);
    expect(status.onChain.blockNumber).toBe(555);
    expect(status.onChain.yesterdayRootMatches).toBe(false);
    expect(status.anchors.counts).toMatchObject({ confirmed: 5, failed: 1, total: 6 });
    expect(status.automation?.poolDrift).toBe(true);
    expect(status.outbox.failed).toBe(2);

    const codes = new Set(status.discrepancies.map((d) => d.code));
    expect(codes.has('ONCHAIN_INTEGRITY_ALERT')).toBe(true);
    expect(codes.has('ONCHAIN_ROOT_MISMATCH')).toBe(true);
    expect(codes.has('LEDGER_POOL_DRIFT')).toBe(true);
    expect(codes.has('BLOCKCHAIN_ANCHOR_FAILED')).toBe(true);
    expect(codes.has('OUTBOX_RELAY_FAILED')).toBe(true);
  });
});
