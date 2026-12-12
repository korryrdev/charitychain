import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Anchor,
  CheckCircle2,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  resolveBrowserRpcUrl,
  verifyDailyDigestAndIntegrityOnChain,
  verifyDonationOnChain,
  verifyEvidenceCommitmentOnChain,
  verifyReportOnChain,
  type OnChainVerifyResult,
} from '@/lib/web3Verify';
import {
  auditApi,
  blockchainAuditApi,
  type AuditIntegrityResponse,
  type BlockchainAnchorListResponse,
  type BlockchainLedgerEntry,
  type BlockchainLedgerListResponse,
} from '../../features/auditTrail/services/audit.api';
import { EvidenceVerifier } from '../../features/auditTrail/components/EvidenceVerifier';
import {
  forensicsApi,
  type LiveBlockchainStatusPayload,
  type LiveForensicStatusPayload,
} from '../../features/forensicAnalytics/services/forensics.api';
import { httpClient } from '../../services/httpClient';
import { getErrorMessage } from '../../services/errorMapper';

const LIVE_POLL_MS = 15_000;
const PAGE_SIZE = 20;

const CONTRACT_LABELS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'evidenceRegistry', label: 'EvidenceRegistry' },
  { key: 'periodAnchor', label: 'PeriodAnchor' },
  { key: 'integrityMonitor', label: 'IntegrityMonitor' },
  { key: 'donationLedger', label: 'DonationLedger' },
  { key: 'caseWorkflow', label: 'CaseWorkflow' },
  { key: 'signatoryRegistry', label: 'SignatoryRegistry' },
  { key: 'chainlinkFx', label: 'ChainlinkFxAndAutomation' },
];

function shortHash(value?: string | null): string {
  if (!value) return '—';
  if (value.length <= 18) return value;
  return `${value.slice(0, 10)}…${value.slice(-6)}`;
}

function formatClock(value?: number | string | null): string {
  if (!value) return 'Syncing…';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

const EVENT_LABELS: Record<string, string> = {
  'donation.recorded': 'Donation / Lot Recorded',
  'physical_cash.received': 'Physical Cash Received at Desk',
  'student_disbursement.completed': 'Student Payout Completed',
  'inventory.batch_received': 'Goods Batch Received into Stock',
  'goods.released': 'Goods Released to Student',
  'inventory.stock_moved': 'Inventory Stock Movement',
  'items.issued': 'In-Kind Items Issued to Case',
  'case.submitted': 'Aid Case Submitted',
  'case.decided': 'Committee Decision Recorded',
  'case.authorized': '2-of-3 Release Authorized',
  'disbursement.recorded': 'Case Payout Disbursed',
  'report.generated': 'Quarterly Report Sealed',
  'daily_digest.anchored': 'Daily Audit Merkle Root Anchored',
};

function formatLedgerAmount(amountMinor?: string | null, currency?: string | null): string | null {
  if (!amountMinor) return null;
  const num = Number(amountMinor);
  if (Number.isNaN(num)) return `${currency ?? ''} ${amountMinor}`.trim();
  if ((currency ?? '').toUpperCase() === 'ITM') {
    return `${num.toLocaleString()} item${num === 1 ? '' : 's'}`;
  }
  const major = num / 100;
  return `${currency ?? 'KES'} ${major.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export function BlockchainAuditPage() {
  const queryClient = useQueryClient();
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [ledgerCategory, setLedgerCategory] = useState('');
  const [ledgerStatus, setLedgerStatus] = useState('');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [relaying, setRelaying] = useState(false);
  const [verifyingLedgerId, setVerifyingLedgerId] = useState<string | null>(null);
  const [ledgerVerifyResults, setLedgerVerifyResults] = useState<
    Record<string, OnChainVerifyResult>
  >({});

  const [statusFilter, setStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [actionBanner, setActionBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(
    null
  );
  const [anchoringDay, setAnchoringDay] = useState<string | null>(null);
  const [busyAnchorId, setBusyAnchorId] = useState<string | null>(null);
  const [rowVerifyResults, setRowVerifyResults] = useState<Record<string, OnChainVerifyResult>>({});

  const [commitment, setCommitment] = useState('');
  const [chainResult, setChainResult] = useState<OnChainVerifyResult | null>(null);
  const [checking, setChecking] = useState(false);

  const [digestDay, setDigestDay] = useState(() => new Date().toISOString().slice(0, 10).replace(/-/g, ''));
  const [digestResult, setDigestResult] = useState<
    (OnChainVerifyResult & { alertRaised?: boolean }) | null
  >(null);
  const [checkingDigest, setCheckingDigest] = useState(false);

  const pollInterval = liveEnabled ? LIVE_POLL_MS : false;

  const liveStatusQuery = useQuery<LiveForensicStatusPayload>({
    queryKey: ['auditor', 'live-status'],
    queryFn: async () => {
      try {
        return await forensicsApi.liveStatus();
      } catch {
        const [blockchain, integrity] = await Promise.all([
          httpClient.get<LiveBlockchainStatusPayload>('/public/blockchain/status').catch(() => null),
          auditApi.integrity().catch(() => null),
        ]);
        return {
          checkedAt: blockchain?.checkedAt ?? new Date().toISOString(),
          blockchain,
          auditIntegrity: integrity as AuditIntegrityResponse | null,
          discrepancies: blockchain?.discrepancies ?? [],
        };
      }
    },
    refetchInterval: pollInterval,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });

  const ledgerQuery = useQuery<BlockchainLedgerListResponse>({
    queryKey: [
      'auditor',
      'blockchain-ledger',
      { category: ledgerCategory, status: ledgerStatus, q: ledgerSearch, page: ledgerPage },
    ],
    queryFn: () =>
      blockchainAuditApi.ledger({
        category: ledgerCategory || undefined,
        status: ledgerStatus || undefined,
        q: ledgerSearch || undefined,
        page: ledgerPage,
        pageSize: PAGE_SIZE,
      }),
    refetchInterval: pollInterval,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });

  const anchorsQuery = useQuery<BlockchainAnchorListResponse>({
    queryKey: ['auditor', 'blockchain-anchors', { status: statusFilter, q: searchQuery, page }],
    queryFn: () =>
      blockchainAuditApi.anchors({
        status: statusFilter || undefined,
        q: searchQuery || undefined,
        page,
        pageSize: PAGE_SIZE,
      }),
    refetchInterval: pollInterval,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });

  const liveStatus = liveStatusQuery.data ?? null;
  const chainStatus = liveStatus?.blockchain ?? null;
  const onChain = chainStatus?.onChain;
  const contracts = chainStatus?.contracts ?? {};
  const integrity = liveStatus?.auditIntegrity ?? null;
  const ledgerItems = ledgerQuery.data?.items ?? [];
  const ledgerTotal = ledgerQuery.data?.total ?? ledgerItems.length;
  const ledgerCounts = ledgerQuery.data?.counts;
  const ledgerTotalPages = Math.max(1, Math.ceil(ledgerTotal / PAGE_SIZE));

  const anchors = anchorsQuery.data?.items ?? [];
  const totalAnchors = anchorsQuery.data?.total ?? anchors.length;
  const totalPages = Math.max(1, Math.ceil(totalAnchors / PAGE_SIZE));

  const isFetching = liveStatusQuery.isFetching || ledgerQuery.isFetching || anchorsQuery.isFetching;
  const lastSyncedAt = Math.max(
    liveStatusQuery.dataUpdatedAt || 0,
    ledgerQuery.dataUpdatedAt || 0,
    anchorsQuery.dataUpdatedAt || 0
  );

  const rpcUrl = resolveBrowserRpcUrl(chainStatus?.network);
  const chainConnected = Boolean(chainStatus?.enabled && onChain?.reachable);
  const integrityAlertActive = Boolean(
    onChain?.yesterdayAlertRaised || onChain?.todayAlertRaised
  );
  const rootMismatchActive =
    onChain?.yesterdayRootMatches === false || onChain?.todayRootMatches === false;

  const handleRefreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['auditor'] });
  };

  const handleRelayPending = async () => {
    setRelaying(true);
    setActionBanner(null);
    try {
      const res = await blockchainAuditApi.relayPending();
      await queryClient.invalidateQueries({ queryKey: ['auditor'] });
      setActionBanner({
        type: 'ok',
        text: `Outbox relay cycle finished: ${res.published} published on-chain, ${res.retried} retried, ${res.failed} failed (${res.claimed} claimed).`,
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: getErrorMessage(err, 'Unable to relay pending blockchain events.'),
      });
    } finally {
      setRelaying(false);
    }
  };

  const handleVerifyLedgerRow = async (entry: BlockchainLedgerEntry) => {
    setVerifyingLedgerId(entry.id);
    try {
      let res: OnChainVerifyResult;
      if (entry.eventName === 'donation.recorded' && entry.summary.lotId) {
        res = await verifyDonationOnChain(
          {
            lotId: entry.summary.lotId,
            recordHash: entry.summary.recordHash ?? undefined,
          },
          {
            rpcUrl,
            contractAddress: contracts.donationLedger ?? undefined,
          }
        );
      } else if (
        entry.eventName === 'report.generated' &&
        entry.summary.year &&
        entry.summary.quarter &&
        entry.summary.version &&
        entry.summary.reportHash
      ) {
        res = await verifyReportOnChain(
          {
            year: entry.summary.year,
            quarter: entry.summary.quarter,
            version: entry.summary.version,
            reportHash: entry.summary.reportHash,
          },
          {
            rpcUrl,
            contractAddress: contracts.periodAnchor ?? undefined,
          }
        );
      } else if (entry.eventName === 'daily_digest.anchored' && entry.summary.day) {
        res = await verifyDailyDigestAndIntegrityOnChain(
          {
            day: entry.summary.day,
            expectedRoot: entry.summary.merkleRoot ?? undefined,
          },
          {
            rpcUrl,
            contractAddress: contracts.periodAnchor ?? undefined,
            integrityMonitorAddress: contracts.integrityMonitor ?? undefined,
          }
        );
      } else if (entry.summary.commitment) {
        res = await verifyEvidenceCommitmentOnChain(
          { commitment: entry.summary.commitment },
          {
            rpcUrl,
            contractAddress: contracts.evidenceRegistry ?? undefined,
          }
        );
      } else {
        res = {
          status: 'NOT_CONFIGURED',
          message: 'Direct contract proof verification is supported for DonationLedger lots, EvidenceRegistry movements, PeriodAnchor reports, and Daily Digests.',
        };
      }
      setLedgerVerifyResults((prev) => ({ ...prev, [entry.id]: res }));
    } finally {
      setVerifyingLedgerId(null);
    }
  };

  const handleAnchorDigest = async (targetDay?: number) => {
    const label = targetDay ? String(targetDay) : 'today';
    setAnchoringDay(label);
    setActionBanner(null);
    try {
      const res = await blockchainAuditApi.anchorDigest(targetDay);
      await queryClient.invalidateQueries({ queryKey: ['auditor'] });
      const txNote = res.onChain?.transactionHash
        ? `Tx ${shortHash(res.onChain.transactionHash)}`
        : res.onChain?.reason === 'already_anchored'
          ? 'Already anchored on PeriodAnchor'
          : res.onChain?.reason || 'Queued in outbox';
      const monitorNote = res.integrity?.verified
        ? 'IntegrityMonitor verified ✓'
        : res.integrity?.reason || 'Monitor pending';
      setActionBanner({
        type: 'ok',
        text: `Day ${res.day} digest (${res.entryCount} audit events, root ${shortHash(res.merkleRoot)}): ${txNote} · ${monitorNote}.`,
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: getErrorMessage(err, 'Unable to anchor daily digest on-chain.'),
      });
    } finally {
      setAnchoringDay(null);
    }
  };

  const handleSubmitAnchor = async (anchorId: string) => {
    setBusyAnchorId(anchorId);
    setActionBanner(null);
    try {
      const res = await blockchainAuditApi.submitAnchor(anchorId);
      await queryClient.invalidateQueries({ queryKey: ['auditor'] });
      setActionBanner({
        type: 'ok',
        text: `Anchor ${res.anchor.reference} submitted (${shortHash(res.anchor.transactionHash)}).`,
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: getErrorMessage(err, 'Failed to submit anchor to blockchain.'),
      });
    } finally {
      setBusyAnchorId(null);
    }
  };

  const handleMonitorAnchor = async (anchorId: string) => {
    setBusyAnchorId(anchorId);
    setActionBanner(null);
    try {
      const res = await blockchainAuditApi.monitorAnchor(anchorId);
      await queryClient.invalidateQueries({ queryKey: ['auditor'] });
      setActionBanner({
        type: 'ok',
        text: `Anchor ${res.anchor.reference} status: ${res.anchor.status} (${res.anchor.confirmations}/${res.anchor.requiredConfirmations} confirmations).`,
      });
    } catch (err) {
      setActionBanner({
        type: 'error',
        text: getErrorMessage(err, 'Failed to check on-chain confirmations.'),
      });
    } finally {
      setBusyAnchorId(null);
    }
  };

  const handleVerifyRowCommitment = async (anchorId: string, hash: string) => {
    setBusyAnchorId(anchorId);
    try {
      const res = await verifyEvidenceCommitmentOnChain(
        { commitment: hash },
        {
          rpcUrl,
          contractAddress: contracts.evidenceRegistry ?? undefined,
        }
      );
      setRowVerifyResults((prev) => ({ ...prev, [anchorId]: res }));
    } finally {
      setBusyAnchorId(null);
    }
  };

  const verifyCommitment = async (e: FormEvent) => {
    e.preventDefault();
    setChecking(true);
    try {
      const res = await verifyEvidenceCommitmentOnChain(
        { commitment },
        {
          rpcUrl,
          contractAddress: contracts.evidenceRegistry ?? undefined,
        }
      );
      setChainResult(res);
    } finally {
      setChecking(false);
    }
  };

  const verifyDigest = async (e: FormEvent) => {
    e.preventDefault();
    const numericDay = Number(digestDay.trim());
    if (!Number.isInteger(numericDay)) return;
    setCheckingDigest(true);
    try {
      const expectedRoot =
        numericDay === onChain?.today
          ? onChain?.todayLocalRoot ?? undefined
          : numericDay === onChain?.yesterday
            ? onChain?.yesterdayLocalRoot ?? undefined
            : undefined;
      const res = await verifyDailyDigestAndIntegrityOnChain(
        { day: numericDay, expectedRoot },
        {
          rpcUrl,
          contractAddress: contracts.periodAnchor ?? undefined,
          integrityMonitorAddress: contracts.integrityMonitor ?? undefined,
        }
      );
      setDigestResult(res);
    } finally {
      setCheckingDigest(false);
    }
  };

  const loadErrors: string[] = [];
  if (liveStatusQuery.isError) {
    loadErrors.push(getErrorMessage(liveStatusQuery.error, 'Failed to load live blockchain status.'));
  }
  if (anchorsQuery.isError) {
    loadErrors.push(getErrorMessage(anchorsQuery.error, 'Failed to load blockchain anchors.'));
  }

  return (
    <main className="portal-page auditor-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Blockchain evidence</p>
          <h1>Verify &amp; operate tamper-evident audit chain.</h1>
        </div>
        <div className="auditor-header-actions">
          <button
            type="button"
            className="secondary-button"
            onClick={() => setLiveEnabled((prev) => !prev)}
            aria-pressed={liveEnabled}
          >
            {liveEnabled ? (
              <>
                <Pause size={14} aria-hidden="true" /> Live sync (15s)
              </>
            ) : (
              <>
                <Play size={14} aria-hidden="true" /> Auto-sync paused
              </>
            )}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={isFetching}
            onClick={() => void handleRefreshAll()}
          >
            <RefreshCw size={14} className={isFetching ? 'cc-spin' : undefined} aria-hidden="true" />
            {isFetching ? 'Syncing…' : 'Refresh'}
          </button>
          <button
            type="button"
            className="cc-btn cc-btn--primary cc-btn--sm"
            disabled={anchoringDay !== null}
            onClick={() => void handleAnchorDigest(onChain?.today)}
          >
            <Anchor size={14} aria-hidden="true" />
            {anchoringDay ? 'Anchoring on-chain…' : "Anchor today's digest"}
          </button>
        </div>
      </header>

      <div className="auditor-live-bar" role="status" aria-live="polite">
        <div className="auditor-live-bar__meta">
          <span className={`auditor-live-dot${liveEnabled ? ' is-live' : ''}`} aria-hidden="true" />
          <span>
            Last synced: <strong>{formatClock(lastSyncedAt || liveStatus?.checkedAt)}</strong>
          </span>
          <span
            className={`auditor-chip${
              integrityAlertActive || rootMismatchActive
                ? ' auditor-chip--danger'
                : chainConnected
                  ? ' auditor-chip--ok'
                  : ' auditor-chip--warn'
            }`}
          >
            {integrityAlertActive || rootMismatchActive ? (
              <ShieldAlert size={13} aria-hidden="true" />
            ) : (
              <ShieldCheck size={13} aria-hidden="true" />
            )}
            {chainConnected
              ? `${chainStatus?.network} · Block #${onChain?.blockNumber ?? '—'}`
              : chainStatus?.enabled
                ? `${chainStatus?.network} · RPC unreachable`
                : 'Anchoring disabled (local ledger mode)'}
          </span>
          {chainStatus?.fx?.rates?.USD != null && (
            <span className="auditor-chip">
              USD/KES: {chainStatus.fx.rates.USD} ({chainStatus.fx.source ?? 'FEED'})
            </span>
          )}
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={anchoringDay !== null}
          onClick={() => void handleAnchorDigest(onChain?.yesterday)}
        >
          <Anchor size={14} aria-hidden="true" />
          Anchor yesterday ({onChain?.yesterday ?? 'UTC-1'})
        </button>
      </div>

      {actionBanner && (
        <div
          className={`auditor-alert-banner ${
            actionBanner.type === 'ok' ? 'auditor-alert-banner--ok' : 'auditor-alert-banner--danger'
          }`}
          role={actionBanner.type === 'error' ? 'alert' : 'status'}
        >
          {actionBanner.type === 'ok' ? (
            <CheckCircle2 size={16} aria-hidden="true" />
          ) : (
            <AlertTriangle size={16} aria-hidden="true" />
          )}
          <div>{actionBanner.text}</div>
        </div>
      )}

      {loadErrors.length > 0 && (
        <div className="auditor-alert-banner auditor-alert-banner--warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>{loadErrors.join(' ')}</div>
        </div>
      )}

      <EvidenceVerifier integrity={integrity} />

      <section className="auditor-chain-panel" aria-label="Daily PeriodAnchor and IntegrityMonitor state">
        <div className="auditor-section-head">
          <h2>Live PeriodAnchor &amp; IntegrityMonitor State</h2>
        </div>
        <div className="auditor-chain-grid">
          <div className="auditor-chain-metric">
            <span>Today ({onChain?.today ?? '—'})</span>
            <strong>
              {onChain?.todayAnchored
                ? onChain.todayRootMatches === false
                  ? 'ROOT MISMATCH'
                  : 'Anchored & Matched'
                : 'Not anchored yet'}
            </strong>
            <small>
              On-chain: <code>{shortHash(onChain?.todayOnChainRoot)}</code> · Local:{' '}
              <code>{shortHash(onChain?.todayLocalRoot)}</code>
            </small>
          </div>
          <div className="auditor-chain-metric">
            <span>Yesterday ({onChain?.yesterday ?? '—'})</span>
            <strong className={onChain?.yesterdayRootMatches === false ? 'is-danger' : undefined}>
              {onChain?.yesterdayAnchored
                ? onChain.yesterdayRootMatches === false
                  ? 'ROOT MISMATCH'
                  : 'Anchored & Matched'
                : 'Not anchored yet'}
            </strong>
            <small>
              On-chain: <code>{shortHash(onChain?.yesterdayOnChainRoot)}</code> · Local:{' '}
              <code>{shortHash(onChain?.yesterdayLocalRoot)}</code>
            </small>
          </div>
          <div className="auditor-chain-metric">
            <span>IntegrityMonitor</span>
            <strong className={integrityAlertActive ? 'is-danger' : undefined}>
              {integrityAlertActive ? 'ALERT RAISED' : chainConnected ? 'Clear' : 'Unavailable'}
            </strong>
            <small>
              Today alert: {onChain?.todayAlertRaised ? 'YES' : 'No'} · Yesterday alert:{' '}
              {onChain?.yesterdayAlertRaised ? 'YES' : 'No'}
            </small>
          </div>
          <div className="auditor-chain-metric">
            <span>Evidence Anchors</span>
            <strong>
              {chainStatus?.anchors?.counts
                ? `${chainStatus.anchors.counts.confirmed} confirmed / ${chainStatus.anchors.counts.total} total`
                : '0 total'}
            </strong>
            <small>
              Queued: {chainStatus?.anchors?.counts?.queued ?? 0} · Submitted:{' '}
              {chainStatus?.anchors?.counts?.submitted ?? 0} · Failed:{' '}
              {chainStatus?.anchors?.counts?.failed ?? 0}
            </small>
          </div>
        </div>
      </section>

      <section className="auditor-chain-panel" aria-label="Deployed smart contracts">
        <div className="auditor-section-head">
          <h2>Deployed Smart Contracts ({chainStatus?.network ?? 'localhost'})</h2>
          <small className="auditor-muted-tag">Browser RPC: {rpcUrl || 'Not configured'}</small>
        </div>
        <div className="auditor-contracts-grid">
          {CONTRACT_LABELS.map(({ key, label }) => {
            const addr = contracts[key];
            return (
              <div key={key} className="auditor-contract-card">
                <span>{label}</span>
                <code>{addr || 'Not deployed'}</code>
              </div>
            );
          })}
        </div>
      </section>

      <section className="auditor-chain-panel" aria-label="On-chain money, goods and case ledger">
        <div className="auditor-section-head">
          <h2>
            On-Chain Money, Goods &amp; Case Ledger ({ledgerCounts?.published ?? 0} anchored /{' '}
            {ledgerCounts?.total ?? ledgerTotal} total)
          </h2>
          <button
            type="button"
            className="secondary-button"
            disabled={relaying}
            onClick={() => void handleRelayPending()}
          >
            <Send size={13} aria-hidden="true" />
            {relaying
              ? 'Relaying to contracts…'
              : `Relay pending now (${ledgerCounts?.pending ?? 0})`}
          </button>
        </div>

        <div className="auditor-toolbar">
          <div className="auditor-tabs" role="tablist" aria-label="Ledger flow category">
            {(
              [
                ['', 'All flows'],
                ['MONEY', 'Money & Cash'],
                ['GOODS', 'Goods & Stock'],
                ['CASES', 'Cases & Payouts'],
                ['DIGESTS', 'Reports & Digests'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value || 'ALL'}
                type="button"
                role="tab"
                aria-selected={ledgerCategory === value}
                className={`auditor-tab${ledgerCategory === value ? ' is-active' : ''}`}
                onClick={() => {
                  setLedgerCategory(value);
                  setLedgerPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="auditor-filters">
            <label className="auditor-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={ledgerSearch}
                onChange={(e) => {
                  setLedgerSearch(e.target.value);
                  setLedgerPage(1);
                }}
                placeholder="Search event, ID, aggregate…"
                aria-label="Search on-chain money and case ledger"
              />
            </label>
            <select
              aria-label="Filter ledger by relay status"
              value={ledgerStatus}
              onChange={(e) => {
                setLedgerStatus(e.target.value);
                setLedgerPage(1);
              }}
            >
              <option value="">All statuses</option>
              <option value="PUBLISHED">Published on-chain</option>
              <option value="PENDING">Pending relay</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>
        </div>

        {ledgerQuery.isLoading ? (
          <p className="loading-state">Loading on-chain money, goods &amp; case ledger…</p>
        ) : ledgerItems.length === 0 ? (
          <div className="auditor-empty">
            <p>
              No blockchain-relayed money, goods, or case events match the current filter yet.
            </p>
          </div>
        ) : (
          <>
            <div className="anomaly-list">
              {ledgerItems.map((entry) => {
                const verify = ledgerVerifyResults[entry.id];
                const amountText = formatLedgerAmount(
                  entry.summary.amountMinor,
                  entry.summary.currency
                );
                const hashDisplay =
                  entry.summary.commitment ||
                  entry.summary.merkleRoot ||
                  entry.summary.reportHash ||
                  entry.summary.sourceRefHash ||
                  entry.summary.recordHash;
                const poolRemainingText = formatLedgerAmount(
                  entry.summary.poolRemainingAfterMinor,
                  entry.summary.currency || 'KES'
                );
                const canDirectVerify =
                  (entry.eventName === 'donation.recorded' && Boolean(entry.summary.lotId)) ||
                  (entry.eventName === 'report.generated' && Boolean(entry.summary.reportHash)) ||
                  (entry.eventName === 'daily_digest.anchored' && Boolean(entry.summary.day)) ||
                  Boolean(entry.summary.commitment);

                return (
                  <article key={entry.id} className="anomaly-case-card">
                    <div className="anomaly-case-card__main">
                      <div className="anomaly-case-card__top">
                        <div>
                          <span className="auditor-code">{entry.contract}</span>{' '}
                          <strong>{EVENT_LABELS[entry.eventName] ?? entry.eventName}</strong>
                        </div>
                        <span
                          className={`auditor-chip${
                            entry.status === 'PUBLISHED'
                              ? ' auditor-chip--ok'
                              : entry.status === 'FAILED'
                                ? ' auditor-chip--danger'
                                : ' auditor-chip--warn'
                          }`}
                        >
                          {entry.status === 'PUBLISHED' ? 'ANCHORED ON-CHAIN' : entry.status}
                        </span>
                      </div>
                      <div className="anomaly-case-card__meta">
                        {entry.summary.receiptCode && (
                          <span>
                            Receipt: <code>{entry.summary.receiptCode}</code>
                          </span>
                        )}
                        {amountText && <span>Amount: {amountText}</span>}
                        {poolRemainingText && (
                          <span>
                            Pool remaining: <strong>{poolRemainingText}</strong>
                          </span>
                        )}
                        {entry.summary.itemName && (
                          <span>
                            Item: <strong>{entry.summary.itemName}</strong>
                            {entry.summary.quantity != null
                              ? ` (${entry.summary.quantity} ${entry.summary.unit ?? 'unit'})`
                              : ''}
                          </span>
                        )}
                        {entry.summary.availableAfter != null && (
                          <span>
                            Stock remaining: <strong>{entry.summary.availableAfter}</strong>
                            {entry.summary.issuedAfter != null
                              ? ` · Issued: ${entry.summary.issuedAfter}`
                              : ''}
                          </span>
                        )}
                        {entry.summary.day && (
                          <span>
                            UTC Day: {entry.summary.day}
                            {entry.summary.entryCount != null
                              ? ` (${entry.summary.entryCount} events)`
                              : ''}
                          </span>
                        )}
                        {entry.summary.year && entry.summary.quarter && (
                          <span>
                            Q{entry.summary.quarter} {entry.summary.year} v{entry.summary.version ?? 1}
                          </span>
                        )}
                        {hashDisplay && (
                          <span>
                            Proof hash: <code>{shortHash(hashDisplay)}</code>
                          </span>
                        )}
                        <span>
                          {entry.publishedAt
                            ? `Anchored ${new Date(entry.publishedAt).toLocaleString('en-KE')}`
                            : `Queued ${new Date(entry.createdAt).toLocaleString('en-KE')}`}
                        </span>
                      </div>
                      {entry.lastError && <p className="auditor-verify-err">{entry.lastError}</p>}
                      {verify && (
                        <p
                          className={
                            verify.status === 'VERIFIED' ? 'auditor-verify-ok' : 'auditor-verify-err'
                          }
                        >
                          <strong>{verify.status}:</strong> {verify.message}
                        </p>
                      )}
                    </div>
                    {canDirectVerify && (
                      <div className="anomaly-case-card__actions">
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={verifyingLedgerId === entry.id}
                          onClick={() => void handleVerifyLedgerRow(entry)}
                        >
                          <Link2 size={13} aria-hidden="true" />
                          {verifyingLedgerId === entry.id ? 'Checking RPC…' : 'Verify on-chain'}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
            {ledgerTotalPages > 1 && (
              <div className="auditor-pagination">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={ledgerPage <= 1}
                  onClick={() => setLedgerPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {ledgerPage} of {ledgerTotalPages} ({ledgerTotal} events)
                </span>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={ledgerPage >= ledgerTotalPages}
                  onClick={() => setLedgerPage((p) => Math.min(ledgerTotalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <section className="auditor-chain-panel" aria-label="Evidence anchor ledger">
        <div className="auditor-section-head">
          <h2>Evidence Anchors ({totalAnchors})</h2>
        </div>

        <div className="auditor-toolbar">
          <div className="auditor-tabs" role="tablist" aria-label="Anchor status filter">
            {(
              [
                ['', 'All'],
                ['CONFIRMED', 'Confirmed'],
                ['SUBMITTED', 'Submitted'],
                ['QUEUED', 'Queued'],
                ['FAILED', 'Failed'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value || 'ALL'}
                type="button"
                role="tab"
                aria-selected={statusFilter === value}
                className={`auditor-tab${statusFilter === value ? ' is-active' : ''}`}
                onClick={() => {
                  setStatusFilter(value);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="auditor-filters">
            <label className="auditor-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Search reference, subject, commitment, tx…"
                aria-label="Search blockchain anchors"
              />
            </label>
          </div>
        </div>

        {anchorsQuery.isLoading ? (
          <p className="loading-state">Loading blockchain anchors…</p>
        ) : anchors.length === 0 ? (
          <div className="auditor-empty">
            <p>
              No evidence anchor records match the current filter yet. Daily audit digests are
              anchored above on <code>PeriodAnchor</code>; individual evidence commitments appear
              here as evidence records are queued and submitted to <code>EvidenceRegistry</code>.
            </p>
          </div>
        ) : (
          <>
            <div className="anomaly-list">
              {anchors.map((item) => {
                const verify = rowVerifyResults[item.id];
                const isBusy = busyAnchorId === item.id;
                return (
                  <article key={item.id} className="anomaly-case-card">
                    <div className="anomaly-case-card__main">
                      <div className="anomaly-case-card__top">
                        <div>
                          <span className="auditor-code">{item.reference}</span>{' '}
                          <strong>{item.subjectKey}</strong>
                        </div>
                        <span
                          className={`auditor-chip${
                            item.status === 'CONFIRMED'
                              ? ' auditor-chip--ok'
                              : item.status === 'FAILED'
                                ? ' auditor-chip--danger'
                                : ' auditor-chip--warn'
                          }`}
                        >
                          {item.status}
                          {item.blockNumber ? ` · Block #${item.blockNumber}` : ''}
                        </span>
                      </div>
                      <div className="anomaly-case-card__meta">
                        <span>
                          Commitment: <code>{shortHash(item.commitment)}</code>
                        </span>
                        {item.transactionHash && (
                          <span>
                            Tx: <code>{shortHash(item.transactionHash)}</code>
                          </span>
                        )}
                        <span>
                          Confirmations: {item.confirmations}/{item.requiredConfirmations}
                        </span>
                      </div>
                      {item.lastError && <p className="auditor-verify-err">{item.lastError}</p>}
                      {verify && (
                        <p
                          className={
                            verify.status === 'VERIFIED' ? 'auditor-verify-ok' : 'auditor-verify-err'
                          }
                        >
                          <strong>{verify.status}:</strong> {verify.message}
                        </p>
                      )}
                    </div>
                    <div className="anomaly-case-card__actions">
                      {(item.status === 'QUEUED' || item.status === 'FAILED') && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={isBusy}
                          onClick={() => void handleSubmitAnchor(item.id)}
                        >
                          <Send size={13} aria-hidden="true" />
                          {isBusy ? 'Submitting…' : 'Submit'}
                        </button>
                      )}
                      {item.status === 'SUBMITTED' && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={isBusy}
                          onClick={() => void handleMonitorAnchor(item.id)}
                        >
                          <RefreshCw size={13} aria-hidden="true" />
                          {isBusy ? 'Checking…' : 'Check confirmations'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={isBusy}
                        onClick={() => void handleVerifyRowCommitment(item.id, item.commitment)}
                      >
                        <Link2 size={13} aria-hidden="true" />
                        Verify on-chain
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
            {totalPages > 1 && (
              <div className="auditor-pagination">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {page} of {totalPages} ({totalAnchors} anchors)
                </span>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <div className="auditor-verifiers-grid">
        <section className="auditor-chain-panel">
          <h2>Verify Commitment on EvidenceRegistry (Web3.js)</h2>
          <form onSubmit={verifyCommitment} className="reconciliation-form">
            <label>
              Commitment Hash (0x...)
              <input
                value={commitment}
                onChange={(e) => {
                  setCommitment(e.target.value);
                  setChainResult(null);
                }}
                placeholder="0x..."
                required
              />
            </label>
            <button type="submit" className="cc-btn cc-btn--primary cc-btn--sm" disabled={checking}>
              {checking ? 'Querying RPC…' : 'Verify On-Chain'}
            </button>
          </form>
          {chainResult && (
            <p className={chainResult.status === 'VERIFIED' ? 'auditor-verify-ok' : 'auditor-verify-err'}>
              <strong>{chainResult.status}:</strong> {chainResult.message}
            </p>
          )}
        </section>

        <section className="auditor-chain-panel">
          <h2>Verify Daily Digest &amp; IntegrityMonitor (PeriodAnchor)</h2>
          <form onSubmit={verifyDigest} className="reconciliation-form">
            <label>
              Calendar Day (YYYYMMDD)
              <input
                value={digestDay}
                onChange={(e) => {
                  setDigestDay(e.target.value);
                  setDigestResult(null);
                }}
                placeholder="20261210"
                required
              />
            </label>
            <button
              type="submit"
              className="cc-btn cc-btn--primary cc-btn--sm"
              disabled={checkingDigest}
            >
              {checkingDigest ? 'Checking contracts…' : 'Check PeriodAnchor & IntegrityMonitor'}
            </button>
          </form>
          {digestResult && (
            <p
              className={
                digestResult.status === 'VERIFIED' ? 'auditor-verify-ok' : 'auditor-verify-err'
              }
            >
              <strong>{digestResult.status}:</strong> {digestResult.message}
            </p>
          )}
        </section>
      </div>

      <p className="auditor-muted-tag">
        The audit trail stores verifiable hashes and state transitions; it does not place raw
        private student or donor records on a public chain.
      </p>
    </main>
  );
}
