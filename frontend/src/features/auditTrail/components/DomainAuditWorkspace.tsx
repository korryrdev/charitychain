import { Link } from 'react-router-dom';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  resolveBrowserRpcUrl,
  verifyDailyDigestAndIntegrityOnChain,
  verifyEvidenceCommitmentOnChain,
  type OnChainVerifyResult,
} from '@/lib/web3Verify';
import { httpClient } from '../../../services/httpClient';
import { getErrorMessage } from '../../../services/errorMapper';
import {
  forensicsApi,
  type LiveBlockchainStatusPayload,
  type LiveForensicStatusPayload,
} from '../../forensicAnalytics/services/forensics.api';
import {
  auditApi,
  type AuditEventListResponse,
  type AuditIntegrityResponse,
} from '../services/audit.api';
import { AuditTimeline } from './AuditTimeline';

const LIVE_POLL_MS = 15_000;
const PAGE_SIZE = 25;

export interface DomainAuditCategory {
  id: string;
  label: string;
  entityTypes: readonly string[];
}

export interface DomainAuditWorkspaceProps {
  domainKey: 'money' | 'goods';
  kicker: string;
  title: string;
  lead: string;
  categories: readonly DomainAuditCategory[];
}

function formatClock(value?: number | string | null): string {
  if (!value) return 'Syncing…';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatKesMinor(minor?: string | null): string {
  const num = Number(minor ?? 0);
  if (Number.isNaN(num)) return 'KES 0';
  return `KES ${(num / 100).toLocaleString('en-KE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

export function DomainAuditWorkspace({
  domainKey,
  kicker,
  title,
  lead,
  categories,
}: DomainAuditWorkspaceProps) {
  const queryClient = useQueryClient();
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState(categories[0]?.id ?? 'all');
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [rpcVerifying, setRpcVerifying] = useState(false);
  const [rpcResult, setRpcResult] = useState<
    (OnChainVerifyResult & { alertRaised?: boolean; day?: number }) | null
  >(null);
  const [verifyingEventId, setVerifyingEventId] = useState<string | null>(null);
  const [eventVerifyResults, setEventVerifyResults] = useState<Record<string, OnChainVerifyResult>>(
    {}
  );

  const activeCategory =
    categories.find((cat) => cat.id === selectedCategory) ?? categories[0];
  const activeEntityTypes = activeCategory?.entityTypes ?? [];
  const pollInterval = liveEnabled ? LIVE_POLL_MS : false;

  const eventsQuery = useQuery<AuditEventListResponse>({
    queryKey: [
      'auditor',
      domainKey,
      'events',
      { category: activeCategory?.id, outcome: outcomeFilter, q: searchQuery, page },
    ],
    queryFn: () =>
      auditApi.events({
        entityTypes: activeEntityTypes,
        outcome: outcomeFilter || undefined,
        q: searchQuery || undefined,
        page,
        pageSize: PAGE_SIZE,
      }),
    refetchInterval: pollInterval,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });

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

  const events = eventsQuery.data?.items ?? [];
  const total = eventsQuery.data?.total ?? events.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const liveStatus = liveStatusQuery.data ?? null;
  const chainStatus = liveStatus?.blockchain ?? null;
  const onChain = chainStatus?.onChain;
  const auditIntegrity = liveStatus?.auditIntegrity ?? null;
  const discrepancies = liveStatus?.discrepancies ?? [];

  const isFetching = eventsQuery.isFetching || liveStatusQuery.isFetching;
  const lastSyncedAt = Math.max(
    eventsQuery.dataUpdatedAt || 0,
    liveStatusQuery.dataUpdatedAt || 0
  );

  const anchoredOnPage = events.filter((e) => Boolean(e.blockchainAnchor)).length;
  const confirmedOnPage = events.filter(
    (e) => e.blockchainAnchor?.status === 'CONFIRMED'
  ).length;

  const chainConnected = Boolean(chainStatus?.enabled && onChain?.reachable);
  const integrityAlertActive = Boolean(
    onChain?.yesterdayAlertRaised || onChain?.todayAlertRaised
  );
  const rootMismatchActive =
    onChain?.yesterdayRootMatches === false || onChain?.todayRootMatches === false;

  const handleRefresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['auditor'] });
  };

  const handleDirectRpcVerify = async () => {
    const targetDay =
      onChain?.yesterday ??
      Number(new Date(Date.now() - 24 * 60 * 60_000).toISOString().slice(0, 10).replace(/-/g, ''));
    setRpcVerifying(true);
    try {
      const res = await verifyDailyDigestAndIntegrityOnChain(
        {
          day: targetDay,
          expectedRoot: onChain?.yesterdayLocalRoot ?? undefined,
        },
        {
          rpcUrl: resolveBrowserRpcUrl(chainStatus?.network),
          contractAddress: chainStatus?.contracts?.periodAnchor ?? undefined,
          integrityMonitorAddress: chainStatus?.contracts?.integrityMonitor ?? undefined,
        }
      );
      setRpcResult({ ...res, day: targetDay });
    } finally {
      setRpcVerifying(false);
    }
  };

  const handleVerifyEventCommitment = async (eventId: string, commitment: string) => {
    setVerifyingEventId(eventId);
    try {
      const res = await verifyEvidenceCommitmentOnChain(
        { commitment },
        {
          rpcUrl: resolveBrowserRpcUrl(chainStatus?.network),
          contractAddress: chainStatus?.contracts?.evidenceRegistry ?? undefined,
        }
      );
      setEventVerifyResults((prev) => ({ ...prev, [eventId]: res }));
    } finally {
      setVerifyingEventId(null);
    }
  };

  const loadErrors: string[] = [];
  if (eventsQuery.isError) {
    loadErrors.push(getErrorMessage(eventsQuery.error, `Failed to load ${domainKey} audit events.`));
  }
  if (liveStatusQuery.isError) {
    loadErrors.push(
      getErrorMessage(liveStatusQuery.error, 'Failed to load live blockchain & integrity status.')
    );
  }

  return (
    <main className="portal-page auditor-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">{kicker}</p>
          <h1>{title}</h1>
          <p className="auditor-lead">{lead}</p>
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
            onClick={() => void handleRefresh()}
          >
            <RefreshCw size={14} className={isFetching ? 'cc-spin' : undefined} aria-hidden="true" />
            {isFetching ? 'Syncing…' : 'Refresh'}
          </button>
          <Link to="/auditor/blockchain" className="secondary-button">
            Contract verifier
          </Link>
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
                : `Local DB ledger (${chainStatus?.anchors?.counts?.confirmed ?? 0} anchored)`}
          </span>
          {auditIntegrity && (
            <span
              className={`auditor-chip${
                auditIntegrity.valid ? ' auditor-chip--ok' : ' auditor-chip--danger'
              }`}
            >
              {auditIntegrity.valid
                ? `Audit chain valid (${auditIntegrity.checked ?? 0} events)`
                : `Audit chain BROKEN (#${auditIntegrity.failedSequence ?? '?'})`}
            </span>
          )}
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={rpcVerifying}
          onClick={() => void handleDirectRpcVerify()}
        >
          <Link2 size={14} aria-hidden="true" />
          {rpcVerifying ? 'Checking contracts…' : 'Verify digest via RPC'}
        </button>
      </div>

      {loadErrors.length > 0 && (
        <div className="auditor-alert-banner auditor-alert-banner--warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>{loadErrors.join(' ')}</div>
        </div>
      )}

      {rpcResult && (
        <div
          className={`auditor-alert-banner ${
            rpcResult.status === 'VERIFIED'
              ? 'auditor-alert-banner--ok'
              : 'auditor-alert-banner--danger'
          }`}
          role="status"
        >
          {rpcResult.status === 'VERIFIED' ? (
            <CheckCircle2 size={16} aria-hidden="true" />
          ) : (
            <ShieldAlert size={16} aria-hidden="true" />
          )}
          <div>
            <strong>Direct Web3 RPC check (Day {rpcResult.day}): {rpcResult.status}</strong> —{' '}
            {rpcResult.message}
          </div>
        </div>
      )}

      {discrepancies.length > 0 && (
        <div className="auditor-alert-banner auditor-alert-banner--danger" role="alert">
          <ShieldAlert size={16} aria-hidden="true" />
          <div>
            <strong>{discrepancies.length} live blockchain/ledger signal(s) active:</strong>{' '}
            {discrepancies[0].title}.{' '}
            <Link to="/auditor/anomalies">Inspect in Anomaly Cases →</Link>
          </div>
        </div>
      )}

      {domainKey === 'money' && chainStatus?.balances?.money && (
        <section
          className="anomaly-summary anomaly-summary--four"
          aria-label="Live electronic and cash pool balances"
        >
          <div>
            <span>Combined pool remaining</span>
            <strong>{formatKesMinor(chainStatus.balances.money.combined.remainingMinor)}</strong>
            <small>
              In: {formatKesMinor(chainStatus.balances.money.combined.inflowMinor)} · Out:{' '}
              {formatKesMinor(chainStatus.balances.money.combined.disbursedMinor)}
            </small>
          </div>
          <div>
            <span>Electronic money remaining</span>
            <strong>{formatKesMinor(chainStatus.balances.money.electronic.remainingMinor)}</strong>
            <small>
              M-Pesa/Bank/Crypto ({chainStatus.balances.money.electronic.lotCount} lots · Out:{' '}
              {formatKesMinor(chainStatus.balances.money.electronic.disbursedMinor)})
            </small>
          </div>
          <div>
            <span>Deposited cash remaining</span>
            <strong>
              {formatKesMinor(chainStatus.balances.money.cashDeposited.remainingMinor)}
            </strong>
            <small>
              Bank-matched cash ({chainStatus.balances.money.cashDeposited.lotCount} lots · Out:{' '}
              {formatKesMinor(chainStatus.balances.money.cashDeposited.disbursedMinor)})
            </small>
          </div>
          <div>
            <span>Cash on hand (awaiting deposit)</span>
            <strong>
              {formatKesMinor(chainStatus.balances.money.cashPendingDeposit.amountMinor)}
            </strong>
            <small>
              {chainStatus.balances.money.cashPendingDeposit.receiptCount} confirmed clerk receipt
              {chainStatus.balances.money.cashPendingDeposit.receiptCount === 1 ? '' : 's'}
            </small>
          </div>
        </section>
      )}

      {domainKey === 'goods' && chainStatus?.balances?.goods && (
        <section
          className="anomaly-summary anomaly-summary--four"
          aria-label="Live warehouse goods balances"
        >
          <div>
            <span>Total goods received</span>
            <strong>{chainStatus.balances.goods.receivedUnits.toLocaleString('en-KE')}</strong>
            <small>Across {chainStatus.balances.goods.batchCount} stock batches</small>
          </div>
          <div>
            <span>Distributed / issued</span>
            <strong>{chainStatus.balances.goods.issuedUnits.toLocaleString('en-KE')}</strong>
            <small>Confirmed handovers to students</small>
          </div>
          <div>
            <span>Reserved for pickup</span>
            <strong>{chainStatus.balances.goods.reservedUnits.toLocaleString('en-KE')}</strong>
            <small>Pending student confirmation/release</small>
          </div>
          <div>
            <span>Remaining available in stock</span>
            <strong>{chainStatus.balances.goods.availableUnits.toLocaleString('en-KE')}</strong>
            <small>Ready for future distribution</small>
          </div>
        </section>
      )}

      <section className="anomaly-summary anomaly-summary--four" aria-label="Audit stream summary">
        <div>
          <span>Matching audit events</span>
          <strong>{total}</strong>
        </div>
        <div>
          <span>Anchored on this page</span>
          <strong>
            {confirmedOnPage} / {anchoredOnPage}
          </strong>
        </div>
        <div>
          <span>Local hash chain</span>
          <strong className={auditIntegrity?.valid === false ? 'is-danger' : undefined}>
            {auditIntegrity ? (auditIntegrity.valid ? 'Valid' : 'BROKEN') : '—'}
          </strong>
        </div>
        <div>
          <span>PeriodAnchor ({onChain?.yesterday ?? 'Yesterday'})</span>
          <strong className={rootMismatchActive || integrityAlertActive ? 'is-danger' : undefined}>
            {integrityAlertActive
              ? 'ALERT RAISED'
              : onChain?.yesterdayRootMatches === true
                ? 'Root Matched'
                : onChain?.yesterdayRootMatches === false
                  ? 'ROOT MISMATCH'
                  : onChain?.yesterdayAnchored
                    ? 'Anchored'
                    : 'Pending'}
          </strong>
        </div>
      </section>

      <div className="auditor-toolbar">
        <div className="auditor-tabs" role="tablist" aria-label={`${kicker} category filter`}>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={activeCategory?.id === cat.id}
              className={`auditor-tab${activeCategory?.id === cat.id ? ' is-active' : ''}`}
              onClick={() => {
                setSelectedCategory(cat.id);
                setPage(1);
              }}
            >
              {cat.label}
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
              placeholder="Search action, entity ID, reason…"
              aria-label={`Search ${domainKey} audit events`}
            />
          </label>
          <select
            aria-label="Filter by outcome"
            value={outcomeFilter}
            onChange={(e) => {
              setOutcomeFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All outcomes</option>
            <option value="SUCCESS">Success</option>
            <option value="FAILURE">Failure</option>
            <option value="DENIED">Denied</option>
          </select>
        </div>
      </div>

      {eventsQuery.isLoading ? (
        <p className="loading-state">Loading tamper-evident audit stream…</p>
      ) : events.length === 0 ? (
        <div className="auditor-empty">
          <p>No {domainKey} audit events match the selected category and filters yet.</p>
        </div>
      ) : (
        <>
          <AuditTimeline
            items={events}
            verifyingId={verifyingEventId}
            verifyResults={eventVerifyResults}
            onVerifyCommitment={(id, commitment) =>
              void handleVerifyEventCommitment(id, commitment)
            }
          />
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
                Page {page} of {totalPages} ({total} events)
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
    </main>
  );
}
