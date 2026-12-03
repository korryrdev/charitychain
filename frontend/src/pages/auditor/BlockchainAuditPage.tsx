import { useEffect, useState, type FormEvent } from 'react';
import { auditApi } from '../../features/auditTrail/services/audit.api';
import { EvidenceVerifier } from '../../features/auditTrail/components/EvidenceVerifier';
import { httpClient } from '../../services/httpClient';
import { getErrorMessage } from '../../services/errorMapper';
import {
  verifyDailyDigestAndIntegrityOnChain,
  verifyEvidenceCommitmentOnChain,
  type OnChainVerifyResult,
} from '@/lib/web3Verify';

interface AuditIntegrity {
  valid: boolean;
  message?: string;
}

interface BlockchainStatusPayload {
  enabled: boolean;
  network: string;
  fx?: {
    source?: string;
    rates?: Record<string, number>;
  };
  onChain?: {
    reachable: boolean;
    yesterday?: number;
    yesterdayAnchored?: boolean;
    yesterdayAlertRaised?: boolean;
    error?: string;
  };
}

export function BlockchainAuditPage() {
  const [integrity, setIntegrity] = useState<AuditIntegrity | null>(null);
  const [chainStatus, setChainStatus] = useState<BlockchainStatusPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [commitment, setCommitment] = useState('');
  const [chainResult, setChainResult] = useState<OnChainVerifyResult | null>(null);
  const [digestDay, setDigestDay] = useState(() => {
    const yesterday = new Date(Date.now() - 24 * 60 * 60_000);
    return yesterday.toISOString().slice(0, 10).replace(/-/g, '');
  });
  const [digestResult, setDigestResult] = useState<
    (OnChainVerifyResult & { alertRaised?: boolean }) | null
  >(null);
  const [checking, setChecking] = useState(false);
  const [checkingDigest, setCheckingDigest] = useState(false);

  useEffect(() => {
    auditApi
      .integrity()
      .then((value) => setIntegrity(value as AuditIntegrity))
      .catch((cause: unknown) => setError(getErrorMessage(cause, 'Failed to verify audit chain.')));

    httpClient
      .get<BlockchainStatusPayload>('/public/blockchain/status')
      .then((value) => setChainStatus(value))
      .catch(() => {
        // Status panel remains optional if endpoint is unreachable in isolated unit renders.
      });
  }, []);

  const verifyCommitment = async (e: FormEvent) => {
    e.preventDefault();
    setChecking(true);
    const res = await verifyEvidenceCommitmentOnChain({ commitment });
    setChainResult(res);
    setChecking(false);
  };

  const verifyDigest = async (e: FormEvent) => {
    e.preventDefault();
    const numericDay = Number(digestDay.trim());
    if (!Number.isInteger(numericDay)) return;
    setCheckingDigest(true);
    const res = await verifyDailyDigestAndIntegrityOnChain({ day: numericDay });
    setDigestResult(res);
    setCheckingDigest(false);
  };

  return (
    <main className="portal-page auditor-page">
      <p className="section-kicker">Blockchain evidence</p>
      <h1>Verify tamper-evident audit chain.</h1>
      {error && <p className="form-error">{error}</p>}
      <EvidenceVerifier integrity={integrity} />

      {chainStatus && (
        <section className="portal-card">
          <h2>Live Network, Chainlink FX &amp; IntegrityMonitor Status</h2>
          <p className="muted">
            Network: <strong>{chainStatus.network}</strong> · Anchoring:{' '}
            <strong>{chainStatus.enabled ? 'Enabled' : 'Disabled (local ledger mode)'}</strong> ·
            Chainlink USD/KES: <strong>{chainStatus.fx?.rates?.USD ?? '—'}</strong> (
            {chainStatus.fx?.source ?? 'OFFLINE_FALLBACK'})
          </p>
          {chainStatus.onChain && (
            <p className="muted">
              RPC Reachable: <strong>{chainStatus.onChain.reachable ? 'Yes' : 'No'}</strong> ·
              Yesterday ({chainStatus.onChain.yesterday}) Anchored:{' '}
              <strong>{chainStatus.onChain.yesterdayAnchored ? 'Yes' : 'No'}</strong> ·
              IntegrityMonitor Alert:{' '}
              <strong>
                {chainStatus.onChain.yesterdayAlertRaised ? 'ALERT RAISED' : 'Clear'}
              </strong>
            </p>
          )}
        </section>
      )}

      <section className="portal-card">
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
          <button type="submit" className="primary-button" disabled={checking}>
            {checking ? 'Querying RPC…' : 'Verify On-Chain'}
          </button>
        </form>
        {chainResult && (
          <p className={chainResult.status === 'VERIFIED' ? 'muted' : 'form-error'}>
            <strong>{chainResult.status}:</strong> {chainResult.message}
          </p>
        )}
      </section>

      <section className="portal-card">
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
              placeholder="20261202"
              required
            />
          </label>
          <button type="submit" className="primary-button" disabled={checkingDigest}>
            {checkingDigest ? 'Checking contracts…' : 'Check PeriodAnchor & IntegrityMonitor'}
          </button>
        </form>
        {digestResult && (
          <p className={digestResult.status === 'VERIFIED' ? 'muted' : 'form-error'}>
            <strong>{digestResult.status}:</strong> {digestResult.message}
          </p>
        )}
      </section>

      <p className="muted">
        The audit trail stores verifiable hashes and state transitions; it does not place raw
        private student or donor records on a public chain.
      </p>
    </main>
  );
}
