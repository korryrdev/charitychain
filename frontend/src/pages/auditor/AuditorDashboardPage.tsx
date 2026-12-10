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
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { api } from '@/lib/api';
import {
  resolveBrowserRpcUrl,
  verifyDailyDigestAndIntegrityOnChain,
  type OnChainVerifyResult,
} from '@/lib/web3Verify';
import { httpClient } from '../../services/httpClient';
import { getErrorMessage } from '../../services/errorMapper';
import {
  forensicsApi,
  type ForensicAnomalyRecord,
  type LiveBlockchainStatusPayload,
  type LiveForensicStatusPayload,
} from '../../features/forensicAnalytics/services/forensics.api';
import { AnomalySummary } from '../../features/forensicAnalytics/components/AnomalySummary';

const LIVE_POLL_MS = 15_000;

interface ForensicSummaryPayload {
  alerts: {
    total: number;
    open: number;
    resolved: number;
    bySeverity: Record<string, number>;
  };
  anomalies: { total: number; open: number };
  rulesCount: number;
  benford: { combined?: { isAnomalous: boolean; sampleSize: number; chiSquare: number } };
}

function formatSyncTime(ts?: number | string | null): string {
  if (!ts) return 'Syncing…';
  const date = typeof ts === 'number' ? new Date(ts) : new Date(ts);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function shortHash(value?: string | null): string {
  if (!value) return '—';
  if (value.length <= 18) return value;
  return `${value.slice(0, 10)}…${value.slice(-6)}`;
}

export function AuditorDashboardPage() {
  const queryClient = useQueryClient();
  const [liveEnabled, setLiveEnabled] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [rpcVerifying, setRpcVerifying] = useState(false);
  const [rpcResult, setRpcResult] = useState<
    (OnChainVerifyResult & { alertRaised?: boolean; day?: number }) | null
  >(null);

  const pollInterval = liveEnabled ? LIVE_POLL_MS : false;

  const anomaliesQuery = useQuery<ForensicAnomalyRecord[]>({
    queryKey: ['auditor', 'anomalies', 'overview'],
    queryFn: async () => {
      const res = await forensicsApi.anomalies({ pageSize: 100 });
      return (res.items ?? res.anomalies ?? []) as ForensicAnomalyRecord[];
    },
    refetchInterval: pollInterval,
    refetchOnWindowFocus: true,
    staleTime: 10_000,
  });

  const summaryQuery = useQuery<ForensicSummaryPayload>({
    queryKey: ['auditor', 'summary'],
    queryFn: () => api.getForensicSummary(),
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
  const summary = summaryQuery.data ?? null;
  const liveStatus = liveStatusQuery.data ?? null;
  const chainStatus = liveStatus?.blockchain ?? null;
  const auditIntegrity = liveStatus?.auditIntegrity ?? null;
  const discrepancies = liveStatus?.discrepancies ?? [];

  const isFetching =
    anomaliesQuery.isFetching || summaryQuery.isFetching || liveStatusQuery.isFetching;

  const lastSyncedAt = Math.max(
    anomaliesQuery.dataUpdatedAt || 0,
    summaryQuery.dataUpdatedAt || 0,
    liveStatusQuery.dataUpdatedAt || 0
  );

  const loadErrors: string[] = [];
  if (anomaliesQuery.isError) {
    loadErrors.push(getErrorMessage(anomaliesQuery.error, 'Unable to load forensic anomalies.'));
  }
  if (summaryQuery.isError) {
    loadErrors.push(getErrorMessage(summaryQuery.error, 'Unable to load forensic summary.'));
  }
  if (liveStatusQuery.isError) {
    loadErrors.push(
      getErrorMessage(liveStatusQuery.error, 'Unable to load live blockchain & audit status.')
    );
  }

  const handleRefreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['auditor'] });
  };

  const handleFullScan = async () => {
    setScanning(true);
    setScanNotice(null);
    try {
      const res = await api.runForensicScan();
      await queryClient.invalidateQueries({ queryKey: ['auditor'] });
      setScanNotice({
        type: 'ok',
        text: `Scanned ${res.rulesRun} rules: ${res.alertsGeneratedCount} new rule alert(s), ${res.anomaliesScanned ?? 0} forensic anomaly item(s) refreshed.`,
      });
    } catch (err) {
      setScanNotice({
        type: 'error',
        text: getErrorMessage(err, 'Unable to execute forensic scan.'),
      });
    } finally {
      setScanning(false);
    }
  };

  const handleDirectRpcVerify = async () => {
    const targetDay =
      chainStatus?.onChain?.yesterday ??
      Number(new Date(Date.now() - 24 * 60 * 60_000).toISOString().slice(0, 10).replace(/-/g, ''));
    setRpcVerifying(true);
    try {
      const res = await verifyDailyDigestAndIntegrityOnChain(
        {
          day: targetDay,
          expectedRoot: chainStatus?.onChain?.yesterdayLocalRoot ?? undefined,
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

  const benford = summary?.benford?.combined;
  const benfordLabel =
    !benford || benford.sampleSize < 20
      ? `Needs 20+ samples (${benford?.sampleSize ?? 0})`
      : benford.isAnomalous
        ? `Anomalous (χ² = ${benford.chiSquare})`
        : `Normal (χ² = ${benford.chiSquare})`;

  const onChain = chainStatus?.onChain;
  const anchorCounts = chainStatus?.anchors?.counts;
  const chainConnected = Boolean(chainStatus?.enabled && onChain?.reachable);
  const integrityAlertActive = Boolean(
    onChain?.yesterdayAlertRaised || onChain?.todayAlertRaised
  );
  const rootMismatchActive =
    onChain?.yesterdayRootMatches === false || onChain?.todayRootMatches === false;

  const monitorStatusLabel = integrityAlertActive
    ? 'ALERT RAISED'
    : rootMismatchActive
      ? 'ROOT MISMATCH'
      : onChain?.reachable
        ? 'Verified Clear'
        : chainStatus?.enabled
          ? 'RPC Offline'
          : 'Local ledger';

  const rootMatchLabel =
    onChain?.yesterdayRootMatches === true
      ? 'Matches local DB'
      : onChain?.yesterdayRootMatches === false
        ? 'MISMATCH DETECTED'
        : onChain?.yesterdayAnchored
          ? 'Anchored on-chain'
          : 'Not anchored yet';

  return (
    <main className="portal-page auditor-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Audit and forensics</p>
          <h1>Investigate evidence, not assumptions.</h1>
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
            disabled={scanning}
            onClick={() => void handleFullScan()}
          >
            {scanning ? 'Running forensic scan…' : 'Run full forensic scan'}
          </button>
        </div>
      </header>

      <div className="auditor-live-bar" role="status" aria-live="polite">
        <div className="auditor-live-bar__meta">
          <span className={`auditor-live-dot${liveEnabled ? ' is-live' : ''}`} aria-hidden="true" />
          <span>
            Last synced: <strong>{formatSyncTime(lastSyncedAt || liveStatus?.checkedAt)}</strong>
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
                : `Local DB ledger (${anchorCounts?.confirmed ?? 0} anchored)`}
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
          {rpcVerifying ? 'Checking contracts…' : 'Verify directly via RPC'}
        </button>
      </div>

      {scanNotice && (
        <p
          className={scanNotice.type === 'error' ? 'form-error' : 'auditor-notice'}
          role={scanNotice.type === 'error' ? 'alert' : 'status'}
        >
          {scanNotice.text}
        </p>
      )}

      {loadErrors.length > 0 && (
        <div className="auditor-alert-banner auditor-alert-banner--warn" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Partial sync issue:</strong> {loadErrors.join(' ')}
          </div>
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
        <section
          className="auditor-discrepancies"
          aria-label="Live blockchain and ledger discrepancies"
        >
          <div className="auditor-section-head">
            <h2>
              <ShieldAlert size={18} aria-hidden="true" /> Live Blockchain &amp; Ledger Signals (
              {discrepancies.length})
            </h2>
            <Link to="/auditor/anomalies">Inspect all anomalies →</Link>
          </div>
          <div className="auditor-signal-list">
            {discrepancies.map((sig) => (
              <article
                key={sig.id}
                className={`auditor-signal-card auditor-signal-card--${sig.severity.toLowerCase()}`}
              >
                <div className="auditor-signal-card__head">
                  <strong>{sig.title}</strong>
                  <span className={`auditor-severity auditor-severity--${sig.severity.toLowerCase()}`}>
                    {sig.severity}
                  </span>
                </div>
                <p>{sig.summary}</p>
                {sig.commitment && (
                  <small>
                    Commitment: <code>{shortHash(sig.commitment)}</code>
                  </small>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      <AnomalySummary anomalies={anomalies} />

      <section className="anomaly-summary anomaly-summary--four" aria-label="Rule engine and Benford overview">
        <div>
          <span>Rule alerts open ({summary?.rulesCount ?? 17} rules)</span>
          <strong>{summary ? summary.alerts.open : '—'}</strong>
        </div>
        <div>
          <span>Critical / High open alerts</span>
          <strong>
            {summary
              ? (summary.alerts.bySeverity?.CRITICAL ?? 0) + (summary.alerts.bySeverity?.HIGH ?? 0)
              : '—'}
          </strong>
        </div>
        <div>
          <span>Benford&apos;s Law (R14)</span>
          <strong>{summary ? benfordLabel : '—'}</strong>
        </div>
        <div>
          <span>On-chain IntegrityMonitor</span>
          <strong className={integrityAlertActive || rootMismatchActive ? 'is-danger' : undefined}>
            {monitorStatusLabel}
          </strong>
        </div>
      </section>

      <section className="auditor-chain-panel" aria-label="Live blockchain and audit reconciliation">
        <div className="auditor-section-head">
          <h2>Live Blockchain &amp; Ledger Truth</h2>
          <Link to="/auditor/blockchain">Open full contract verifier →</Link>
        </div>
        <div className="auditor-chain-grid">
          <div className="auditor-chain-metric">
            <span>PeriodAnchor ({onChain?.yesterday ?? 'Yesterday'})</span>
            <strong>{rootMatchLabel}</strong>
            <small>
              On-chain: <code>{shortHash(onChain?.yesterdayOnChainRoot)}</code> · Local:{' '}
              <code>{shortHash(onChain?.yesterdayLocalRoot)}</code>
            </small>
          </div>
          <div className="auditor-chain-metric">
            <span>Evidence Anchors</span>
            <strong>
              {anchorCounts
                ? `${anchorCounts.confirmed} confirmed / ${anchorCounts.failed} failed`
                : '—'}
            </strong>
            <small>
              Queued: {anchorCounts?.queued ?? 0} · Submitted: {anchorCounts?.submitted ?? 0} ·
              Outbox failed: {chainStatus?.outbox?.failed ?? 0}
            </small>
          </div>
          <div className="auditor-chain-metric">
            <span>Donation Pool Drift</span>
            <strong className={chainStatus?.automation?.poolDrift ? 'is-danger' : undefined}>
              {chainStatus?.automation
                ? chainStatus.automation.poolDrift
                  ? 'DRIFT DETECTED'
                  : 'Balanced'
                : '—'}
            </strong>
            <small>
              Today&apos;s digest queued:{' '}
              {chainStatus?.automation
                ? chainStatus.automation.needsDailyDigest
                  ? 'Pending'
                  : 'Queued'
                : '—'}
            </small>
          </div>
          <div className="auditor-chain-metric">
            <span>Latest Confirmed Anchor</span>
            <strong>
              {chainStatus?.anchors?.latestConfirmed?.reference ?? 'None yet'}
            </strong>
            <small>
              Block #{chainStatus?.anchors?.latestConfirmed?.blockNumber ?? '—'} ·{' '}
              <code>{shortHash(chainStatus?.anchors?.latestConfirmed?.transactionHash)}</code>
            </small>
          </div>
        </div>
      </section>

      <div className="auditor-actions">
        <Link to="/auditor/forensic-rules">Forensic rules (R01–R17) &amp; Benford</Link>
        <Link to="/auditor/fund-flow-dag">Fund flow DAG</Link>
        <Link to="/auditor/anomalies">Anomaly cases ({anomalies.length})</Link>
        <Link to="/auditor/money">Money audit</Link>
        <Link to="/auditor/goods">Goods audit</Link>
        <Link to="/auditor/blockchain">Blockchain evidence</Link>
        <Link to="/auditor/quarterly-reports">Quarterly reports</Link>
      </div>
    </main>
  );
}
