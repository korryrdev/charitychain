import React, { useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, getCertificateSvgUrl } from '@/lib/api';
import { verifyDonationOnChain, type OnChainVerifyResult } from '@/lib/web3Verify';
import { useTranslation } from '@/app/i18n/I18nContext';
import { StatusChip } from '@/components/StatusChip';
import { Money } from '@/components/Money';
import { DonorBadge } from '@/components/ui/Badge';
import { SankeyFlow } from './SankeyFlow';
import {
  Search,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  ChevronDown,
  Layers,
  ArrowRight,
  Clock,
  Sparkles,
  AlertTriangle,
  RefreshCw,
  Award,
  Copy,
  Check,
  X,
  FileCheck2,
  Shield,
  Coins,
  GraduationCap,
} from 'lucide-react';
import type { DonationTrace } from '@/types';

const SAMPLE_CODES = [
  { code: 'MRC-C18CC465C2E10C03', label: 'M-Pesa STK Gift' },
  { code: 'MLK-4821-9034', label: 'Paybill Intake' },
  { code: 'MLK-CAMPUS-DROP', label: 'In-kind Goods' },
];

export const TracePage: React.FC = () => {
  const { t } = useTranslation();
  const { receiptCode: routeCode } = useParams<{ receiptCode?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryParam = searchParams.get('receipt') || searchParams.get('code') || routeCode || '';

  const [searchInput, setSearchInput] = useState(queryParam);
  const [submittedCode, setSubmittedCode] = useState(queryParam);
  const [techDetailsOpen, setTechDetailsOpen] = useState(false);
  const [chainVerifyState, setChainVerifyState] = useState<{
    code: string;
    result: OnChainVerifyResult;
  } | null>(null);
  const [verifyingChain, setVerifyingChain] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const activeCode = (queryParam || submittedCode).trim().toUpperCase();
  const chainVerify = chainVerifyState?.code === activeCode ? chainVerifyState.result : null;

  const { data: donation, isLoading, isError } = useQuery<DonationTrace | null>({
    queryKey: ['trace', activeCode],
    queryFn: () => api.getDonationTrace(activeCode),
    enabled: Boolean(activeCode),
    staleTime: 60_000,
  });

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const code = searchInput.trim().toUpperCase();
    if (code) {
      setSubmittedCode(code);
      setSearchParams({ code });
    }
  };

  const handleSelectSample = (code: string) => {
    setSearchInput(code);
    setSubmittedCode(code);
    setSearchParams({ code });
  };

  const handleCopyCode = async (code: string) => {
    if (!navigator.clipboard?.writeText) return;
    await navigator.clipboard.writeText(code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div className="access-workspace cc-trace-page">
      {/* Header Banner */}
      <header className="cc-access-header cc-trace-header">
        <div>
          <p className="section-kicker">Public on-chain verification</p>
          <h1>{t('traceTitle') || 'Track a donation.'}</h1>
          <p className="cc-policy-lead">
            Verify how contributions flow into tamper-evident FIFO lots and disburse to vetted campus student cases. Every shilling and in-kind donation is notarized with cryptographic proofs on Polygon Amoy.
          </p>
        </div>
      </header>

      {/* Search Bar Card */}
      <section className="cc-policy-card cc-trace-search-card" aria-label="Search donation trace">
        <form onSubmit={handleSearch} className="cc-trace-search-form" noValidate>
          <div className="cc-trace-input-wrap">
            <Search size={18} className="cc-trace-search-icon" aria-hidden="true" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t('tracePlaceholder') || 'E.G. MLK-7F3K-92QD OR M-PESA REFERENCE'}
              className="cc-trace-input"
              aria-label="Receipt code or reference"
              required
            />
            {searchInput && (
              <button
                type="button"
                className="cc-icon-btn cc-trace-clear-btn"
                onClick={() => setSearchInput('')}
                aria-label="Clear input"
              >
                <X size={15} />
              </button>
            )}
          </div>
          <button type="submit" className="cc-btn cc-btn--primary cc-trace-submit-btn">
            <Search size={15} aria-hidden="true" />
            <span>{t('traceButton') || 'Find donation'}</span>
          </button>
        </form>

        <div className="cc-trace-sample-row">
          <span className="cc-trace-sample-label">Try sample receipt:</span>
          <div className="cc-trace-sample-pills">
            {SAMPLE_CODES.map((item) => (
              <button
                key={item.code}
                type="button"
                className="cc-trace-sample-pill"
                onClick={() => handleSelectSample(item.code)}
              >
                <code>{item.code}</code>
                <small>({item.label})</small>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Initial Educational State when no search code active */}
      {!activeCode && (
        <section className="cc-trace-framework" aria-label="How on-chain tracing works">
          <div className="cc-trace-framework__intro">
            <h2>How CharityChain on-chain tracing works</h2>
            <p className="cc-policy-lead">
              CharityChain never exposes private student records or touches cryptocurrency for donations. Instead, normal fiat contributions are cryptographically certified so anyone can audit impact in real time.
            </p>
          </div>

          <div className="cc-trace-pillars-grid">
            <article className="cc-policy-card cc-trace-pillar">
              <div className="cc-trace-pillar__icon" aria-hidden="true">
                <Coins size={22} strokeWidth={2} />
              </div>
              <h3>1. Certified Fiat Inflow</h3>
              <p>
                Contributions through M-Pesa STK Push, Paybill, or bank wire are reconciled against institutional ledger records. Each transaction is stamped with a unique, permanent receipt code (<code>MRC-...</code> or <code>MLK-...</code>).
              </p>
            </article>

            <article className="cc-policy-card cc-trace-pillar">
              <div className="cc-trace-pillar__icon" aria-hidden="true">
                <ShieldCheck size={22} strokeWidth={2} />
              </div>
              <h3>2. Polygon Amoy Notarization</h3>
              <p>
                Each intake lot generates a SHA-256 Merkle root notarized on the Polygon Amoy blockchain. Audit evidence is pinned to IPFS, ensuring public proof of existence without exposing private banking data.
              </p>
            </article>

            <article className="cc-policy-card cc-trace-pillar">
              <div className="cc-trace-pillar__icon" aria-hidden="true">
                <GraduationCap size={22} strokeWidth={2} />
              </div>
              <h3>3. Algorithmic FIFO Aid</h3>
              <p>
                Pooled funds are allocated strictly in First-In, First-Out sequence to committee-vetted student cases (tuition, upkeep, emergency). Donors can verify the exact cases their shillings unlocked.
              </p>
            </article>
          </div>

          <div className="cc-trace-guide-grid">
            <div className="cc-policy-card cc-trace-guide-box">
              <div className="cc-trace-guide-box__head">
                <FileCheck2 size={18} className="cc-warning-icon" aria-hidden="true" />
                <h4>Where to find your receipt code</h4>
              </div>
              <p>
                Check your confirmation notification or donor history. Receipt codes follow the format <code>MRC-XXXX-XXXX</code> or <code>MLK-XXXX-XXXX</code> and are sent via SMS or downloadable as official SVG certificates.
              </p>
            </div>

            <div className="cc-policy-card cc-trace-guide-box">
              <div className="cc-trace-guide-box__head">
                <Shield size={18} className="cc-primary-icon" aria-hidden="true" />
                <h4>Student privacy &amp; KDPA 2019 compliance</h4>
              </div>
              <p>
                In strict compliance with the Kenya Data Protection Act 2019, student identities are protected. Case allocations display anonymized case references (e.g. <code>AID-9041</code>) so aid recipients are never stigmatized.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Loading State */}
      {Boolean(activeCode) && isLoading && (
        <section className="cc-policy-card cc-trace-loading" role="status">
          <RefreshCw size={24} className="cc-spin" aria-hidden="true" />
          <p>Querying audit ledger for receipt <code>{activeCode}</code>…</p>
        </section>
      )}

      {/* Not Found State */}
      {Boolean(activeCode) && !isLoading && !donation && !isError && (
        <section className="cc-cases-empty" role="alert">
          <span className="cc-empty__icon" aria-hidden="true">
            <AlertTriangle size={24} strokeWidth={1.8} />
          </span>
          <h3>{t('receiptNotFound') || 'Receipt code not found'}</h3>
          <p>
            {t('receiptNotFoundDesc') ||
              `We could not find an anchored donation lot matching "${activeCode}". Please check the spelling from your M-Pesa SMS or confirmation slip.`}
          </p>
          <div className="cc-donor-header-actions">
            <button
              type="button"
              className="cc-btn cc-btn--secondary cc-btn--sm"
              onClick={() => handleSelectSample('MRC-C18CC465C2E10C03')}
            >
              Try sample receipt
            </button>
            <Link to="/help" className="cc-btn cc-btn--secondary cc-btn--sm">
              Contact support
            </Link>
          </div>
        </section>
      )}

      {/* Trace Result Display */}
      {!isLoading && donation && (
        <div className="cc-trace-results-stack">
          {/* Main Lot Summary Card */}
          <section className="cc-policy-card cc-trace-summary-card" aria-label="Donation trace details">
            <div className="cc-trace-summary-card__head">
              <div className="cc-trace-summary-card__title-row">
                <div>
                  <span className="cc-section-label">{t('receiptCode') || 'Official Receipt Code'}</span>
                  <div className="cc-donate-tracking-row">
                    <h2 className="cc-cases-ref">{donation.receiptCode}</h2>
                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                      onClick={() => handleCopyCode(donation.receiptCode)}
                    >
                      {copiedCode ? <Check size={14} /> : <Copy size={14} />}
                      <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>

                <div className="cc-trace-summary-card__amount-row">
                  <Money
                    amountMinor={donation.amountMinor}
                    currency={donation.currency}
                    className="cc-policy-stat__value"
                  />
                  <StatusChip status={donation.status} />
                  <a
                    href={getCertificateSvgUrl(donation.receiptCode)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cc-btn cc-btn--secondary cc-btn--sm"
                  >
                    <Award size={14} aria-hidden="true" />
                    <span>Certificate</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                </div>
              </div>

              {/* Donor Recognition & Privacy */}
              <div className="cc-trace-donor-box">
                {donation.donorBadge && <DonorBadge tier={donation.donorBadge} />}
                <div>
                  <span className="cc-trace-donor-label">{t('donorRecognition') || 'Donor recognition'}</span>
                  <strong className="cc-trace-donor-name">
                    {donation.donorDisplayMode === 'ANONYMOUS'
                      ? t('anonymous') || 'Anonymous Supporter'
                      : donation.donorAlias}
                  </strong>
                </div>
              </div>
            </div>

            {/* Metadata 4-col Grid */}
            <div className="cc-trace-meta-grid">
              <div>
                <span className="cc-trace-meta-label">{t('railChannel') || 'Payment Rail'}</span>
                <StatusChip status={donation.channel} />
              </div>
              <div>
                <span className="cc-trace-meta-label">{t('recordedTime') || 'Recorded on'}</span>
                <span className="cc-trace-meta-val">
                  {new Date(donation.recordedAt).toLocaleDateString('en-KE', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <div>
                <span className="cc-trace-meta-label">{t('sourceReference') || 'Source Reference'}</span>
                <span className="cc-trace-meta-val font-mono">{donation.sourceRef}</span>
              </div>
              <div>
                <span className="cc-trace-meta-label">Earmark</span>
                <span className="cc-trace-meta-val">
                  {donation.earmark ? donation.earmark : 'General Fund (Unrestricted)'}
                </span>
              </div>
            </div>

            {/* Visual Sankey Lot Allocation Flow */}
            <SankeyFlow
              totalAmountMinor={donation.amountMinor}
              currency={donation.currency}
              channel={donation.channel}
              receiptCode={donation.receiptCode}
              allocations={donation.allocations}
            />

            {/* Impact / Student Case Allocations */}
            <div className="cc-trace-allocations-section">
              <div className="cc-trace-allocations-head">
                <h3 className="cc-section-label">
                  <Layers size={15} aria-hidden="true" />
                  <span>Student Case Allocation Impact</span>
                </h3>
                <span className="cc-notification-card__time">
                  {donation.allocations.length} case{donation.allocations.length === 1 ? '' : 's'} supported
                </span>
              </div>

              {donation.allocations.length === 0 ? (
                <div className="cc-donor-empty-inline">
                  <p>
                    This donation lot is actively held in the common emergency pool and will be disbursed in strict FIFO order to upcoming approved student cases.
                  </p>
                </div>
              ) : (
                <div className="cc-trace-alloc-list">
                  {donation.allocations.map((alloc) => (
                    <article key={alloc.id} className="cc-trace-alloc-item">
                      <div className="cc-trace-alloc-item__id">
                        <div className="cc-trace-alloc-check" aria-hidden="true">
                          ✓
                        </div>
                        <div>
                          <div className="cc-trace-alloc-title">
                            <strong className="cc-cases-ref">{alloc.caseNumber}</strong>
                            <span className="cc-cases-cat">{alloc.caseCategory}</span>
                          </div>
                          <span className="cc-notification-card__time">
                            Allocated on{' '}
                            {new Date(alloc.allocatedAt).toLocaleDateString('en-KE', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </div>
                      </div>

                      <div className="cc-trace-alloc-item__amount">
                        <Money
                          amountMinor={alloc.amountMinor}
                          currency={donation.currency}
                          className="cc-pharmacy-num"
                        />
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            {/* Verified Audit Ledger Card */}
            <div className="cc-trace-ledger-card">
              <div className="cc-trace-ledger-head">
                <div className="cc-trace-ledger-icon" aria-hidden="true">
                  <ShieldCheck size={22} />
                </div>
                <div>
                  <h4>Recorded on Polygon Amoy Audit Ledger</h4>
                  <p className="cc-policy-stat__sub">
                    Cryptographic proof notarized on smart contract <code>DonationLedger</code>.
                  </p>
                </div>
              </div>

              <div className="cc-trace-ledger-actions">
                <button
                  type="button"
                  disabled={verifyingChain}
                  onClick={async () => {
                    setVerifyingChain(true);
                    const res = await verifyDonationOnChain({
                      lotId: donation.lotId,
                      recordHash: donation.recordHash,
                    });
                    setChainVerifyState({ code: activeCode, result: res });
                    setVerifyingChain(false);
                  }}
                  className="cc-btn cc-btn--primary cc-btn--sm"
                >
                  <RefreshCw size={13} className={verifyingChain ? 'cc-spin' : undefined} aria-hidden="true" />
                  <span>{verifyingChain ? 'Checking RPC…' : 'Verify on Web3.js RPC'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTechDetailsOpen(!techDetailsOpen)}
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                >
                  <span>{techDetailsOpen ? 'Hide audit fingerprint' : 'View audit fingerprint'}</span>
                  <ChevronDown
                    size={14}
                    className={`transition-transform ${techDetailsOpen ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </div>

              {chainVerify && (
                <div
                  role="status"
                  className={`cc-notice ${
                    chainVerify.status === 'VERIFIED'
                      ? 'cc-notice--success'
                      : chainVerify.status === 'MISMATCH'
                        ? 'cc-notice--danger'
                        : 'cc-notice--warning'
                  }`}
                >
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <div>
                    <strong>On-Chain Status ({chainVerify.status}):</strong> {chainVerify.message}
                    {chainVerify.contractAddress && (
                      <p className="font-mono text-xs">Contract: {chainVerify.contractAddress}</p>
                    )}
                    {chainVerify.onChainHash && (
                      <p className="font-mono text-xs">On-Chain recordHash: {chainVerify.onChainHash}</p>
                    )}
                  </div>
                </div>
              )}

              {techDetailsOpen && (
                <div className="cc-trace-fingerprint">
                  <div>
                    <span className="cc-trace-meta-label">Audit Record Hash (SHA-256):</span>
                    <code className="cc-code-tag break-all">{donation.recordHash}</code>
                  </div>
                  {donation.txHash && (
                    <div>
                      <span className="cc-trace-meta-label">Blockchain Notarization Transaction:</span>
                      <a
                        href={`https://amoy.polygonscan.com/tx/${donation.txHash}`}
                        target="_blank"
                        rel="noreferrer"
                        className="cc-link cc-code-tag"
                      >
                        <span>{donation.txHash}</span>
                        <ExternalLink size={12} aria-hidden="true" />
                      </a>
                    </div>
                  )}
                  {donation.blockNumber && (
                    <div>
                      <span className="cc-trace-meta-label">Block Number:</span>
                      <code>#{donation.blockNumber.toLocaleString()}</code>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default TracePage;
