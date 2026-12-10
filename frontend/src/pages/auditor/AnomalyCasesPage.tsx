import { Link } from 'react-router-dom';
import { useMemo, useState } from 'react';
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
import { api } from '@/lib/api';
import {
  resolveBrowserRpcUrl,
  verifyEvidenceCommitmentOnChain,
  type OnChainVerifyResult,
} from '@/lib/web3Verify';
import type { ForensicAlert } from '@/types';
import { httpClient } from '../../services/httpClient';
import { getErrorMessage } from '../../services/errorMapper';
import {
  forensicsApi,
  type ForensicAnomalyRecord,
  type LiveBlockchainStatusPayload,
  type LiveForensicStatusPayload,
} from '../../features/forensicAnalytics/services/forensics.api';

const LIVE_POLL_MS = 15_000;

type SourceTab = 'ALL' | 'OPERATIONAL' | 'RULES' | 'BLOCKCHAIN';

function formatTimestamp(value?: string | number | null): string {
  if (!value) return '—';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatClock(value?: number | string | null): string {
  if (!value) return 'Syncing…';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function shortHash(value?: string | null): string {
  if (!value) return '—';
  if (value.length <= 18) return value;
  return `${value.slice(0, 10)}…${value.slice(-6)}`;
}

export function AnomalyCasesPage() {
  const queryClient = useQueryClient();
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [sourceTab, setSourceTab] = useState<SourceTab>('ALL');
  const [severityFilter, setSeverityFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(
    null
  );
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [verifyResults, setVerifyResults] = useState<Record<string, OnChainVerifyResult>>({});

  const pollInterval = liveEnabled ? LIVE_POLL_MS : false;

  const anomaliesQuery = useQuery<ForensicAnomalyRecord[]>({
    queryKey: ['auditor', 'anomalies', { status: statusFilter, severity: severityFilter, q: searchQuery }],
    queryFn: async () => {
      const res = await forensicsApi.anomalies({
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        q: searchQuery || undefined,
        pageSize: 100,
      });
      return (res.items ?? res.anomalies ?? []) as ForensicAnomalyRecord[];
    },
    refetchInterval: pollInterval,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });

  const ruleAlertsQuery = useQuery<ForensicAlert[]>({
    queryKey: ['auditor', 'rule-alerts'],
    queryFn: () => api.getForensicAlerts(),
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
        const blockchain = await httpClient.get<LiveBlockchainStatusPayload>(
          '/public/blockchain/status'
        );
        return {
          checkedAt: blockchain.checkedAt ?? new Date().toISOString(),
          blockchain,
          auditIntegrity: null,
          discrepancies: blockchain.discrepancies ?? [],
        };
      }
    },
    refetchInterval: pollInterval,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });

  const anomalies = anomaliesQuery.data ?? [];
  const allRuleAlerts = ruleAlertsQuery.data ?? [];
  const liveStatus = liveStatusQuery.data ?? null;
  const chainStatus = liveStatus?.blockchain ?? null;
  const discrepancies = liveStatus?.discrepancies ?? [];

  const filteredRuleAlerts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allRuleAlerts.filter((alert) => {
      if (severityFilter && String(alert.severity).toUpperCase() !== severityFilter) return false;
      if (statusFilter) {
        const mappedStatus = String(alert.status || '').toUpperCase();
        if (statusFilter === 'RESOLVED' && mappedStatus !== 'RESOLVED') return false;
        if (statusFilter !== 'RESOLVED' && mappedStatus === 'RESOLVED') return false;
      }
      if (q) {
        const hay = `${alert.ruleId} ${alert.why} ${alert.subjectId} ${alert.subjectKind}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allRuleAlerts, severityFilter, statusFilter, searchQuery]);

  const filteredSignals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return discrepancies.filter((sig) => {
      if (severityFilter && String(sig.severity).toUpperCase() !== severityFilter) return false;
      if (q) {
        const hay = `${sig.code} ${sig.title} ${sig.summary} ${sig.commitment ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [discrepancies, severityFilter, searchQuery]);

  const isFetching =
    anomaliesQuery.isFetching || ruleAlertsQuery.isFetching || liveStatusQuery.isFetching;

  const lastSyncedAt = Math.max(
    anomaliesQuery.dataUpdatedAt || 0,
    ruleAlertsQuery.dataUpdatedAt || 0,
    liveStatusQuery.dataUpdatedAt || 0
  );

  const handleRefresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['auditor'] });
  };

  const handleRunScan = async () => {
    setScanning(true);
    setScanMessage(null);
    try {
      let text = '';
      try {
        const unified = await api.runForensicScan();
        text = `Unified scan complete: ${unified.rulesRun} rules checked, ${unified.alertsGeneratedCount} new rule alert(s), ${unified.anomaliesScanned ?? 0} operational anomaly item(s).`;
      } catch {
        const fallback = await forensicsApi.scan();
        text = `Operational scan complete: ${fallback.detected ?? 0} anomaly item(s) detected.`;
      }
      await queryClient.invalidateQueries({ queryKey: ['auditor'] });
      setScanMessage({ type: 'ok', text });
    } catch (cause: unknown) {
      setScanMessage({
        type: 'error',
        text: getErrorMessage(cause, 'Failed to run forensic scan.'),
      });
    } finally {
      setScanning(false);
    }
  };

  const handleVerifyCommitment = async (id: string, commitment: string) => {
    setVerifyingId(id);
    try {
      const result = await verifyEvidenceCommitmentOnChain(
        { commitment },
        {
          rpcUrl: resolveBrowserRpcUrl(chainStatus?.network),
          contractAddress: chainStatus?.contracts?.evidenceRegistry ?? undefined,
        }
      );
      setVerifyResults((prev) => ({ ...prev, [id]: result }));
    } finally {
      setVerifyingId(null);
    }
  };

  const chainConnected = Boolean(chainStatus?.enabled && chainStatus?.onChain?.reachable);
  const showSignals = sourceTab === 'ALL' || sourceTab === 'BLOCKCHAIN';
  const showOperational = sourceTab === 'ALL' || sourceTab === 'OPERATIONAL';
  const showRuleAlerts = sourceTab === 'ALL' || sourceTab === 'RULES';

  const errorMessages: string[] = [];
  if (anomaliesQuery.isError) {
    errorMessages.push(getErrorMessage(anomaliesQuery.error, 'Failed to load anomalies.'));
  }
  if (liveStatusQuery.isError) {
    errorMessages.push(
      getErrorMessage(liveStatusQuery.error, 'Failed to load live blockchain status.')
    );
  }

  return (
    <main className="portal-page auditor-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Forensic cases</p>
          <h1>Detected anomalies</h1>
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
          <button
            type="button"
            className="cc-btn cc-btn--primary cc-btn--sm"
            disabled={scanning}
            onClick={() => void handleRunScan()}
          >
            {scanning ? 'Scanning backend & chain…' : 'Run controlled scan'}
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
              discrepancies.length > 0
                ? ' auditor-chip--danger'
                : chainConnected
                  ? ' auditor-chip--ok'
                  : ' auditor-chip--warn'
            }`}
          >
            {discrepancies.length > 0 ? (
              <ShieldAlert size={13} aria-hidden="true" />
            ) : (
              <ShieldCheck size={13} aria-hidden="true" />
            )}
            {discrepancies.length > 0
              ? `${discrepancies.length} live blockchain/ledger signal(s)`
              : chainConnected
                ? `${chainStatus?.network} Block #${chainStatus?.onChain?.blockNumber ?? '—'} · Clear`
                : 'Local ledger verified'}
          </span>
        </div>
        <Link to="/auditor/blockchain" className="secondary-button">
          Open contract verifier
        </Link>
      </div>

      {scanMessage && (
        <p
          className={scanMessage.type === 'error' ? 'form-error' : 'auditor-notice'}
          role={scanMessage.type === 'error' ? 'alert' : 'status'}
        >
          {scanMessage.text}
        </p>
      )}

      {errorMessages.length > 0 && (
        <div className="auditor-alert-banner auditor-alert-banner--warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>{errorMessages.join(' ')}</div>
        </div>
      )}

      <div className="auditor-toolbar">
        <div className="auditor-tabs" role="tablist" aria-label="Anomaly source filter">
          {(
            [
              ['ALL', `All (${anomalies.length + filteredRuleAlerts.length + filteredSignals.length})`],
              ['BLOCKCHAIN', `Blockchain & Ledger (${filteredSignals.length})`],
              ['OPERATIONAL', `Operational Cases (${anomalies.length})`],
              ['RULES', `Rule Alerts R01–R17 (${filteredRuleAlerts.length})`],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={sourceTab === value}
              className={`auditor-tab${sourceTab === value ? ' is-active' : ''}`}
              onClick={() => setSourceTab(value)}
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
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search rule, title, entity, commitment…"
              aria-label="Search anomalies"
            />
          </label>
          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
          >
            <option value="">All severities</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="DETECTED">Detected</option>
            <option value="TRIAGED">Triaged</option>
            <option value="INVESTIGATING">Investigating</option>
            <option value="CONFIRMED">Confirmed</option>
            <option value="RESOLVED">Resolved</option>
            <option value="DISMISSED">Dismissed</option>
          </select>
        </div>
      </div>

      {showSignals && filteredSignals.length > 0 && (
        <section className="auditor-discrepancies" aria-label="Live blockchain discrepancies">
          <div className="auditor-section-head">
            <h2>
              <ShieldAlert size={18} aria-hidden="true" /> Live Blockchain &amp; Ledger Signals (
              {filteredSignals.length})
            </h2>
          </div>
          <div className="auditor-signal-list">
            {filteredSignals.map((sig) => {
              const verify = verifyResults[sig.id];
              return (
                <article
                  key={sig.id}
                  className={`auditor-signal-card auditor-signal-card--${sig.severity.toLowerCase()}`}
                >
                  <div className="auditor-signal-card__head">
                    <div>
                      <span className="auditor-code">{sig.code}</span>
                      <strong>{sig.title}</strong>
                    </div>
                    <span className={`auditor-severity auditor-severity--${sig.severity.toLowerCase()}`}>
                      {sig.severity}
                    </span>
                  </div>
                  <p>{sig.summary}</p>
                  <div className="auditor-signal-card__foot">
                    <small>
                      Source: {sig.source} · Checked {formatTimestamp(sig.detectedAt)}
                      {sig.commitment ? (
                        <>
                          {' '}
                          · Commitment: <code>{shortHash(sig.commitment)}</code>
                        </>
                      ) : null}
                    </small>
                    <div className="auditor-signal-card__actions">
                      {sig.commitment && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={verifyingId === sig.id}
                          onClick={() => void handleVerifyCommitment(sig.id, sig.commitment!)}
                        >
                          <Link2 size={13} aria-hidden="true" />
                          {verifyingId === sig.id ? 'Checking RPC…' : 'Verify on-chain'}
                        </button>
                      )}
                      <Link to="/auditor/blockchain" className="secondary-button">
                        Inspect chain
                      </Link>
                    </div>
                  </div>
                  {verify && (
                    <p
                      className={
                        verify.status === 'VERIFIED' ? 'auditor-verify-ok' : 'auditor-verify-err'
                      }
                    >
                      {verify.status === 'VERIFIED' ? (
                        <CheckCircle2 size={14} aria-hidden="true" />
                      ) : (
                        <AlertTriangle size={14} aria-hidden="true" />
                      )}
                      <strong>{verify.status}:</strong> {verify.message}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {showOperational && (
        <section className="auditor-case-section" aria-label="Operational forensic anomalies">
          <div className="auditor-section-head">
            <h2>Operational Forensic Anomalies ({anomalies.length})</h2>
          </div>

          {anomaliesQuery.isLoading ? (
            <p className="loading-state">Loading forensic anomalies…</p>
          ) : anomalies.length === 0 ? (
            <div className="auditor-empty">
              <p>No operational anomalies match the current filters.</p>
            </div>
          ) : (
            <div className="anomaly-list">
              {anomalies.map((item) => {
                const anchor = item.blockchainAnchor;
                const verify = verifyResults[item.id];
                const statusLabel = item.status ?? item.investigation?.status ?? 'UNREVIEWED';
                return (
                  <article key={item.id} className="anomaly-case-card">
                    <div className="anomaly-case-card__main">
                      <div className="anomaly-case-card__top">
                        <Link to={`/auditor/anomalies/${item.id}`} className="anomaly-case-card__title">
                          <strong>{item.ruleCode ?? item.type}</strong>
                          {item.title ? <span> — {item.title}</span> : null}
                        </Link>
                        <div className="anomaly-case-card__badges">
                          <span
                            className={`auditor-severity auditor-severity--${String(
                              item.severity
                            ).toLowerCase()}`}
                          >
                            {item.severity}
                          </span>
                          <span className="auditor-status-badge">{statusLabel}</span>
                        </div>
                      </div>
                      {item.summary && <p className="anomaly-case-card__summary">{item.summary}</p>}
                      <div className="anomaly-case-card__meta">
                        <span>Seen: {formatTimestamp(item.lastSeenAt ?? item.detectedAt)}</span>
                        {item.occurrenceCount ? <span>Occurrences: {item.occurrenceCount}</span> : null}
                        {anchor ? (
                          <span
                            className={`auditor-chip${
                              anchor.status === 'CONFIRMED'
                                ? ' auditor-chip--ok'
                                : anchor.status === 'FAILED'
                                  ? ' auditor-chip--danger'
                                  : ' auditor-chip--warn'
                            }`}
                          >
                            On-chain: {anchor.status}
                            {anchor.blockNumber ? ` (#${anchor.blockNumber})` : ''} ·{' '}
                            {shortHash(anchor.commitment)}
                          </span>
                        ) : (
                          <span className="auditor-muted-tag">Not anchored on-chain</span>
                        )}
                      </div>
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
                      {anchor?.commitment && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={verifyingId === item.id}
                          onClick={() => void handleVerifyCommitment(item.id, anchor.commitment)}
                        >
                          <Link2 size={13} aria-hidden="true" />
                          {verifyingId === item.id ? 'Checking…' : 'Verify chain'}
                        </button>
                      )}
                      <Link to={`/auditor/anomalies/${item.id}`} className="secondary-button">
                        Investigate →
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {showRuleAlerts && (
        <section className="auditor-case-section" aria-label="Rule engine alerts">
          <div className="auditor-section-head">
            <h2>Forensic Rule Alerts R01–R17 ({filteredRuleAlerts.length})</h2>
            <Link to="/auditor/forensic-rules">Manage &amp; resolve rule alerts →</Link>
          </div>
          {ruleAlertsQuery.isLoading ? (
            <p className="loading-state">Loading forensic rule alerts…</p>
          ) : filteredRuleAlerts.length === 0 ? (
            <div className="auditor-empty">
              <p>No forensic rule alerts match the current filters.</p>
            </div>
          ) : (
            <div className="anomaly-list">
              {filteredRuleAlerts.map((alert) => (
                <article key={alert.id} className="anomaly-case-card">
                  <div className="anomaly-case-card__main">
                    <div className="anomaly-case-card__top">
                      <Link to="/auditor/forensic-rules" className="anomaly-case-card__title">
                        <strong>{alert.ruleId}</strong>
                        <span> — {alert.why}</span>
                      </Link>
                      <div className="anomaly-case-card__badges">
                        <span
                          className={`auditor-severity auditor-severity--${String(
                            alert.severity
                          ).toLowerCase()}`}
                        >
                          {alert.severity}
                        </span>
                        <span className="auditor-status-badge">{alert.status}</span>
                      </div>
                    </div>
                    <div className="anomaly-case-card__meta">
                      <span>
                        Subject: {alert.subjectKind} ({alert.subjectId})
                      </span>
                      <span>Risk score: {alert.riskScore}</span>
                      <span>Created: {formatTimestamp(alert.createdAt)}</span>
                    </div>
                  </div>
                  <div className="anomaly-case-card__actions">
                    <Link to="/auditor/forensic-rules" className="secondary-button">
                      Review rule →
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
