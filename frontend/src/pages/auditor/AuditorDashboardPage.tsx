import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { httpClient } from '../../services/httpClient';
import { forensicsApi } from '../../features/forensicAnalytics/services/forensics.api';
import {
  AnomalySummary,
  type ForensicAnomaly
} from '../../features/forensicAnalytics/components/AnomalySummary';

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

interface BlockchainStatusSnippet {
  enabled: boolean;
  network: string;
  onChain?: {
    reachable: boolean;
    yesterdayAnchored?: boolean;
    yesterdayAlertRaised?: boolean;
  };
}

export function AuditorDashboardPage() {
  const [anomalies, setAnomalies] = useState<ForensicAnomaly[]>([]);
  const [summary, setSummary] = useState<ForensicSummaryPayload | null>(null);
  const [chainStatus, setChainStatus] = useState<BlockchainStatusSnippet | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      forensicsApi.anomalies(),
      api.getForensicSummary(),
      httpClient.get<BlockchainStatusSnippet>('/public/blockchain/status')
    ]).then(([anomaliesRes, summaryRes, chainRes]) => {
      if (cancelled) return;
      if (anomaliesRes.status === 'fulfilled') {
        const val = anomaliesRes.value as Record<string, unknown>;
        const list = (val?.items ?? val?.anomalies ?? []) as ForensicAnomaly[];
        setAnomalies(list);
      }
      if (summaryRes.status === 'fulfilled') {
        setSummary(summaryRes.value);
      }
      if (chainRes.status === 'fulfilled') {
        setChainStatus(chainRes.value);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const handleFullScan = async () => {
    setScanning(true);
    setScanNotice(null);
    try {
      const res = await api.runForensicScan();
      setReloadTick((t) => t + 1);
      setScanNotice(
        `Scanned ${res.rulesRun} rules: ${res.alertsGeneratedCount} new rule alert(s), ${res.anomaliesScanned ?? 0} forensic anomaly scan item(s).`
      );
    } catch (err) {
      setScanNotice(err instanceof Error ? err.message : 'Unable to execute forensic scan.');
    } finally {
      setScanning(false);
    }
  };

  const benford = summary?.benford?.combined;
  const benfordLabel = !benford || benford.sampleSize < 20
    ? `Needs 20+ samples (${benford?.sampleSize ?? 0})`
    : benford.isAnomalous
      ? `Anomalous (χ² = ${benford.chiSquare})`
      : `Normal (χ² = ${benford.chiSquare})`;

  return (
    <main className="portal-page auditor-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Audit and forensics</p>
          <h1>Investigate evidence, not assumptions.</h1>
        </div>
        <button
          type="button"
          className="cc-btn cc-btn--primary cc-btn--sm"
          disabled={scanning}
          onClick={() => void handleFullScan()}
        >
          {scanning ? 'Running forensic scan…' : 'Run full forensic scan'}
        </button>
      </header>

      {scanNotice && (
        <p className="muted" role="status">
          {scanNotice}
        </p>
      )}

      <AnomalySummary anomalies={anomalies} />

      {summary && (
        <section className="anomaly-summary" aria-label="Rule engine and Benford overview">
          <div>
            <span>Rule alerts open ({summary.rulesCount} rules)</span>
            <strong>{summary.alerts.open}</strong>
          </div>
          <div>
            <span>Critical / High open alerts</span>
            <strong>
              {(summary.alerts.bySeverity?.CRITICAL ?? 0) + (summary.alerts.bySeverity?.HIGH ?? 0)}
            </strong>
          </div>
          <div>
            <span>Benford&apos;s Law (R14)</span>
            <strong>{benfordLabel}</strong>
          </div>
          <div>
            <span>On-chain IntegrityMonitor</span>
            <strong>
              {chainStatus?.onChain?.yesterdayAlertRaised
                ? 'ALERT RAISED'
                : chainStatus?.onChain?.reachable
                  ? 'Clear'
                  : chainStatus?.enabled
                    ? 'Offline'
                    : 'Local ledger'}
            </strong>
          </div>
        </section>
      )}

      <div className="auditor-actions">
        <Link to="/auditor/forensic-rules">Forensic rules (R01–R17) &amp; Benford</Link>
        <Link to="/auditor/fund-flow-dag">Fund flow DAG</Link>
        <Link to="/auditor/anomalies">Anomaly cases</Link>
        <Link to="/auditor/money">Money audit</Link>
        <Link to="/auditor/goods">Goods audit</Link>
        <Link to="/auditor/blockchain">Blockchain evidence</Link>
        <Link to="/auditor/quarterly-reports">Quarterly reports</Link>
      </div>
    </main>
  );
}
