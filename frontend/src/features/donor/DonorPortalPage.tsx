import React, { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  HandHeart,
  Layers,
  Link2,
  Package,
  PlusCircle,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { donorIdentityApi } from '../donorIdentity/services/donorIdentity.api';
import { useAuth } from '../authentication/hooks/useAuth';
import { TierBadge } from '../recognitionTiers/components/TierBadge';
import { getErrorMessage } from '../../services/errorMapper';
import type { BadgeTier, DisplayMode } from '@/types';

interface LotAllocationItem {
  id: string;
  amountMinor: string;
  allocatedAt: string;
  caseNumber: string;
  needCategory: string;
  state: string;
  justification?: string;
}

interface DonorLotItem {
  id: string;
  receiptCode: string;
  channel: string;
  currency: string;
  totalAmountMinor: string;
  remainingAmountMinor: string;
  isExhausted: boolean;
  earmark?: string | null;
  createdAt: string;
  allocations: LotAllocationItem[];
}

interface DonorBadgeItem {
  id: string;
  tier: string;
  academicYear?: string | null;
  awardedAt: string;
}

interface DonorDashboardPayload {
  donorRef?: string;
  user?: { id: string; name: string; email: string };
  profile?: {
    id: string;
    publicAlias?: string | null;
    recognitionTier?: string | null;
    totalContribution?: string | number | null;
    moneyContribution?: string | number | null;
    goodsContribution?: string | number | null;
  };
  summary?: {
    totalDonatedMinor?: string;
    totalAllocatedMinor?: string;
    totalRemainingMinor?: string;
    casesSupportedCount?: number;
    lotsCount?: number;
    activeTrackingCount?: number;
    verifiedReceiptsCount?: number;
  };
  nextTier?: {
    tier: string;
    targetMinor?: number;
    remainingMinor: string | number;
    progressPercent: number;
  } | null;
  settings?: {
    displayMode?: string;
    publicAlias?: string | null;
    confirmedName?: string | null;
    publicListed?: boolean;
    showContributionTotal?: boolean;
    showRecognitionTier?: boolean;
  };
  lots?: DonorLotItem[];
  badges?: DonorBadgeItem[];
}

const TIER_ORDER = ['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'PATRON'];
const TIER_THRESHOLDS_MINOR: Record<string, number> = {
  BRONZE: 100000,     // KES 1,000
  SILVER: 500000,     // KES 5,000
  GOLD: 2500000,      // KES 25,000
  PLATINUM: 10000000, // KES 100,000
  PATRON: 50000000,   // KES 500,000
};

function formatMinorKes(minor: string | number | null | undefined): string {
  const value = Number(minor || 0) / 100;
  return new Intl.NumberFormat('en-KE', {
    style: 'currency',
    currency: 'KES',
    maximumFractionDigits: 0,
  }).format(value);
}

function computeNextTier(
  currentTier: string | null | undefined,
  backendNextTier: DonorDashboardPayload['nextTier'],
  totalDonatedMinor: number
) {
  const normCurrent = currentTier?.toUpperCase();
  const currentIndex = normCurrent ? TIER_ORDER.indexOf(normCurrent) : -1;

  let targetTier = backendNextTier?.tier?.toUpperCase();
  const targetIndex = targetTier ? TIER_ORDER.indexOf(targetTier) : -1;

  // If backend says next tier is lower or equal to what donor already has, promote to the true next tier
  if (currentIndex >= 0 && (targetIndex <= currentIndex || !targetTier)) {
    if (currentIndex < TIER_ORDER.length - 1) {
      targetTier = TIER_ORDER[currentIndex + 1];
    } else {
      return null; // Top milestone reached!
    }
  }

  if (!targetTier) targetTier = 'BRONZE';

  const targetThreshold = TIER_THRESHOLDS_MINOR[targetTier] ?? 100000;
  const remainingMinor = Math.max(0, targetThreshold - totalDonatedMinor);
  const progressPercent = Math.min(100, Math.round((totalDonatedMinor / targetThreshold) * 100));

  return {
    tier: targetTier,
    remainingMinor,
    progressPercent,
  };
}

export function DonorPortalPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<'CONTRIBUTIONS' | 'CLAIM' | 'SETTINGS'>('CONTRIBUTIONS');

  // Receipt claim state
  const [claimReceiptCode, setClaimReceiptCode] = useState('');
  const [claimDonorIdentity, setClaimDonorIdentity] = useState('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimSuccess, setClaimSuccess] = useState<string | null>(null);

  // Expanded lots state
  const [expandedLots, setExpandedLots] = useState<Record<string, boolean>>({});

  // Settings form state
  const [displayMode, setDisplayMode] = useState<DisplayMode>('ALIAS');
  const [customAlias, setCustomAlias] = useState('');
  const [showBadge, setShowBadge] = useState(true);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSuccess, setSettingsSuccess] = useState(false);

  // Fetch live donor dashboard
  const {
    data: dashboard,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery<DonorDashboardPayload>({
    queryKey: ['donor-dashboard'],
    queryFn: async () => {
      const data = (await donorIdentityApi.dashboard()) as DonorDashboardPayload;
      if (data?.settings) {
        setDisplayMode((data.settings.displayMode as DisplayMode) || 'ALIAS');
        setCustomAlias(data.settings.publicAlias || '');
        setShowBadge(Boolean(data.settings.showRecognitionTier));
      }
      return data;
    },
    staleTime: 15_000,
  });

  // Claim receipt mutation
  const claimMutation = useMutation({
    mutationFn: (payload: { receiptCode: string; donorIdentity?: string }) =>
      donorIdentityApi.claimReceipt(payload) as Promise<{ message?: string; receiptCode?: string }>,
    onSuccess: (res) => {
      setClaimSuccess(res.message || `Receipt ${res.receiptCode ?? ''} linked successfully.`);
      setClaimReceiptCode('');
      setClaimDonorIdentity('');
      setClaimError(null);
      void queryClient.invalidateQueries({ queryKey: ['donor-dashboard'] });
      setTimeout(() => setClaimSuccess(null), 5000);
    },
    onError: (err: unknown) => {
      setClaimError(getErrorMessage(err, 'Failed to link donation receipt.'));
      setClaimSuccess(null);
    },
  });

  // Update settings mutation
  const settingsMutation = useMutation({
    mutationFn: (newSettings: Record<string, unknown>) =>
      donorIdentityApi.updatePortalSettings(newSettings) as Promise<unknown>,
    onSuccess: () => {
      setSettingsSuccess(true);
      setSettingsError(null);
      void queryClient.invalidateQueries({ queryKey: ['donor-dashboard'] });
      setTimeout(() => setSettingsSuccess(false), 3000);
    },
    onError: (err: unknown) => {
      setSettingsError(getErrorMessage(err, 'Failed to save settings.'));
    },
  });

  const handleClaimSubmit = (e: FormEvent) => {
    e.preventDefault();
    const code = claimReceiptCode.trim().toUpperCase();
    if (!code) return;
    claimMutation.mutate({
      receiptCode: code,
      donorIdentity: claimDonorIdentity.trim() || undefined,
    });
  };

  const handleSettingsSubmit = (e: FormEvent) => {
    e.preventDefault();
    settingsMutation.mutate({
      displayMode,
      publicAlias: customAlias.trim() || undefined,
      publicListed: displayMode !== 'ANONYMOUS',
      showContributionTotal: false,
      showRecognitionTier: showBadge,
    });
  };

  const toggleLotExpansion = (lotId: string) => {
    setExpandedLots((prev) => ({ ...prev, [lotId]: !prev[lotId] }));
  };

  const rawTier = dashboard?.profile?.recognitionTier;
  const currentTier = (rawTier && rawTier !== 'UNRANKED' ? rawTier : null) as BadgeTier | null;
  const summary = dashboard?.summary;
  const lots = useMemo(() => dashboard?.lots ?? [], [dashboard]);

  const totalDonatedMinor = Number(summary?.totalDonatedMinor || 0);
  const nextTier = useMemo(
    () => computeNextTier(currentTier, dashboard?.nextTier, totalDonatedMinor),
    [currentTier, dashboard?.nextTier, totalDonatedMinor]
  );

  const loadError = error ? getErrorMessage(error, 'Unable to load donor credentials.') : null;

  return (
    <main className="portal-page donor-page access-workspace donor-workspace donor-dapp-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Cryptographic impact proof</p>
          <h1>Impact badges &amp; certificates.</h1>
          <p className="cc-policy-lead">
            Every shilling and verified goods contribution is notarized in FIFO order. Track cryptographic proofs on Polygon Amoy, download official certificates, and manage public recognition privacy.
          </p>
        </div>

        <div className="cc-donor-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw
              size={15}
              strokeWidth={2}
              className={isFetching ? 'cc-spin' : undefined}
              aria-hidden="true"
            />
            <span>{isFetching ? 'Syncing…' : 'Sync on chain'}</span>
          </button>

          <Link to="/donor/goods" className="cc-btn cc-btn--secondary cc-btn--sm">
            <Package size={15} strokeWidth={2} aria-hidden="true" />
            <span>Donate goods</span>
          </Link>

          <Link to="/donor/donate" className="cc-btn cc-btn--primary cc-btn--sm">
            <HandHeart size={15} strokeWidth={2} aria-hidden="true" />
            <span>Donate money</span>
          </Link>
        </div>
      </header>

      {loadError && (
        <div role="alert" className="cc-notice cc-notice--danger cc-access-banner">
          <AlertCircle size={18} strokeWidth={2} aria-hidden="true" />
          <p>{loadError}</p>
        </div>
      )}

      {/* Hero Supporter & Milestone Card */}
      <section className="cc-dapp-hero" aria-label="Supporter recognition status">
        <div className="cc-dapp-hero__head">
          <div>
            <div className="cc-dapp-hero__meta">
              <span className="cc-dapp-hero__tag">
                <ShieldCheck size={13} aria-hidden="true" />
                <span>Verified Supporter</span>
              </span>
              {dashboard?.donorRef && (
                <span className="cc-dapp-hero__ref">
                  {dashboard.donorRef.slice(0, 16)}…
                </span>
              )}
            </div>
            <h2>
              Welcome back, {dashboard?.settings?.publicAlias || user?.name || 'Supporter'}!
            </h2>
            <p>
              Your contributions are tracked under a strict FIFO allocation policy. Tamper-evident receipts and lot disbursements are certified through cryptographic proofs.
            </p>
          </div>

          <div className="cc-dapp-hero__badge-card">
            <div className="cc-dapp-hero__badge-icon" aria-hidden="true">
              <Award size={26} strokeWidth={2} />
            </div>
            <div>
              <span className="cc-dapp-hero__badge-label">Current Recognition</span>
              <div className="cc-dapp-hero__badge-name">
                <span>{currentTier ? `${currentTier} Supporter` : 'Starter Contributor'}</span>
                {currentTier && <TierBadge tier={currentTier} />}
              </div>
            </div>
          </div>
        </div>

        {nextTier ? (
          <div className="cc-dapp-hero__progress">
            <div className="cc-dapp-hero__progress-head">
              <span className="cc-dapp-hero__progress-label">
                <Sparkles size={14} className="cc-warning-icon" aria-hidden="true" />
                <span>Next Milestone: <strong>{nextTier.tier} Tier</strong></span>
              </span>
              <span>
                <strong>{nextTier.progressPercent}%</strong> Completed · Need{' '}
                <strong>{formatMinorKes(nextTier.remainingMinor)}</strong> more
              </span>
            </div>
            <progress
              className="cc-donor-progress"
              max={100}
              value={nextTier.progressPercent}
              aria-label={`Progress toward ${nextTier.tier} tier`}
            >
              {nextTier.progressPercent}%
            </progress>
          </div>
        ) : (
          <div className="cc-dapp-hero__progress">
            <p className="cc-registry-muted">
              Top recognition milestone achieved! Thank you for your continued leadership in supporting campus students.
            </p>
          </div>
        )}
      </section>

      {/* 4 Impact Summary Cards */}
      <section className="cc-donor-summary" aria-label="Donation impact overview">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Total Donated</span>
            <Coins size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{formatMinorKes(summary?.totalDonatedMinor)}</strong>
          <p className="cc-policy-stat__sub">
            {summary?.lotsCount || 0} intake lot{summary?.lotsCount === 1 ? '' : 's'} recorded
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Directly Allocated</span>
            <Layers size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{formatMinorKes(summary?.totalAllocatedMinor)}</strong>
          <p className="cc-policy-stat__sub">Consumed by vetted campus cases</p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Students Supported</span>
            <FileCheck2 size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {summary?.casesSupportedCount || 0} Student{summary?.casesSupportedCount === 1 ? '' : 's'}
          </strong>
          <p className="cc-policy-stat__sub">Tuition, medicine &amp; upkeep</p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Wall Display Mode</span>
            {dashboard?.settings?.displayMode === 'ANONYMOUS' ? (
              <EyeOff size={16} strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <Eye size={16} strokeWidth={1.9} aria-hidden="true" />
            )}
          </div>
          <strong className="cc-policy-stat__value">
            {dashboard?.settings?.displayMode === 'ANONYMOUS'
              ? 'Anonymous'
              : dashboard?.settings?.displayMode === 'NAMED'
              ? 'Real Name'
              : 'Alias Handle'}
          </strong>
          <p className="cc-policy-stat__sub">
            {dashboard?.settings?.displayMode === 'ANONYMOUS'
              ? 'Hidden from public wall'
              : dashboard?.settings?.publicAlias || user?.name || 'Publicly listed'}
          </p>
        </article>
      </section>

      {/* Tabs navigation */}
      <div className="cc-filter-pills" role="tablist" aria-label="Badges & certificates tabs">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'CONTRIBUTIONS'}
          className={`cc-filter-pill ${activeTab === 'CONTRIBUTIONS' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('CONTRIBUTIONS')}
        >
          <Layers size={14} aria-hidden="true" />
          <span>FIFO lot disbursements ({lots.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'CLAIM'}
          className={`cc-filter-pill ${activeTab === 'CLAIM' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('CLAIM')}
        >
          <PlusCircle size={14} aria-hidden="true" />
          <span>Link existing receipt</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'SETTINGS'}
          className={`cc-filter-pill ${activeTab === 'SETTINGS' ? 'is-active' : ''}`}
          onClick={() => setActiveTab('SETTINGS')}
        >
          <Eye size={14} aria-hidden="true" />
          <span>Recognition wall visibility</span>
        </button>
      </div>

      {/* Tab 1: FIFO Lots & Allocations */}
      {activeTab === 'CONTRIBUTIONS' && (
        <section className="cc-policy-card" aria-labelledby="dapp-lots-heading">
          <div className="cc-policy-card__head">
            <div>
              <p className="section-kicker">Disbursement ledger</p>
              <h2 id="dapp-lots-heading">Recorded donation lots</h2>
              <p className="cc-policy-card__sub">
                Contributions are notarized as distinct FIFO lots. You can trace each receipt on the public ledger or inspect student aid cases supported.
              </p>
            </div>
            <Link to="/trace" className="cc-btn cc-btn--secondary cc-btn--sm">
              <Search size={14} aria-hidden="true" />
              <span>Public ledger trace</span>
            </Link>
          </div>

          {isLoading ? (
            <p className="cc-registry-muted" role="status">
              Loading donation lots…
            </p>
          ) : lots.length === 0 ? (
            <div className="cc-cases-empty">
              <span className="cc-empty__icon" aria-hidden="true">
                <HandHeart size={24} strokeWidth={1.6} />
              </span>
              <h3>No contributions linked yet</h3>
              <p>
                When you contribute via M-Pesa, Paybill, bank wire, or drop off in-kind goods, your confirmed receipt appears here with on-chain cryptographic proofs.
              </p>
              <div className="cc-donor-header-actions">
                <Link to="/donor/donate" className="cc-btn cc-btn--primary cc-btn--sm">
                  Make a donation
                </Link>
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  onClick={() => setActiveTab('CLAIM')}
                >
                  Link existing receipt
                </button>
              </div>
            </div>
          ) : (
            <div className="cc-dapp-lots-stack">
              {lots.map((lot) => {
                const isExpanded = Boolean(expandedLots[lot.id]);
                const totalMinor = Number(lot.totalAmountMinor);
                const remainingMinor = Number(lot.remainingAmountMinor);
                const allocatedMinor = totalMinor - remainingMinor;
                const percentAllocated =
                  totalMinor > 0 ? Math.round((allocatedMinor / totalMinor) * 100) : 0;

                return (
                  <article key={lot.id} className="cc-dapp-lot-card">
                    <div className="cc-dapp-lot-card__head">
                      <div>
                        <div className="cc-dapp-lot-card__identity">
                          <strong className="cc-cases-ref">{lot.receiptCode}</strong>
                          <span className="cc-cases-cat">{lot.channel.replaceAll('_', ' ')}</span>
                          {lot.isExhausted ? (
                            <span className="cc-status-pill cc-status-pill--active">
                              100% Disbursed
                            </span>
                          ) : (
                            <span className="cc-status-pill cc-status-pill--info">
                              Active in pool
                            </span>
                          )}
                        </div>
                        <span className="cc-notification-card__time">
                          Recorded on{' '}
                          {new Date(lot.createdAt).toLocaleDateString(undefined, {
                            dateStyle: 'medium',
                          })}
                          {lot.earmark ? ` · Earmark: ${lot.earmark}` : ''}
                        </span>
                      </div>

                      <div className="cc-dapp-lot-card__actions">
                        <div className="cc-policy-stat__value">
                          {formatMinorKes(totalMinor)}
                        </div>
                        <Link
                          to={`/trace?receipt=${encodeURIComponent(lot.receiptCode)}`}
                          className="cc-btn cc-btn--secondary cc-btn--sm"
                        >
                          <ShieldCheck size={14} aria-hidden="true" />
                          <span>Audit</span>
                        </Link>
                        <a
                          href={`/api/v1/public/certificate/${encodeURIComponent(lot.receiptCode)}?format=pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className="cc-btn cc-btn--secondary cc-btn--sm"
                        >
                          <span>Certificate (PDF)</span>
                          <ExternalLink size={13} aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          className="cc-icon-btn"
                          aria-label={isExpanded ? 'Collapse case allocations' : 'Expand case allocations'}
                          onClick={() => toggleLotExpansion(lot.id)}
                        >
                          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                      </div>
                    </div>

                    <div className="cc-dapp-lot-card__progress">
                      <div className="cc-dapp-hero__progress-head">
                        <span>Allocation progress</span>
                        <strong>{percentAllocated}% allocated to verified cases</strong>
                      </div>
                      <progress
                        className="cc-donor-progress"
                        max={100}
                        value={percentAllocated}
                        aria-label={`Allocation progress for ${lot.receiptCode}`}
                      >
                        {percentAllocated}%
                      </progress>
                    </div>

                    {isExpanded && (
                      <div className="cc-dapp-lot-card__allocations">
                        <h4 className="cc-section-label">
                          <Layers size={14} aria-hidden="true" />
                          <span>Where your contribution went (FIFO lot allocations)</span>
                        </h4>

                        {lot.allocations.length === 0 ? (
                          <div className="cc-donor-empty-inline">
                            <p>
                              This donation lot is safely queued in the campus pool and will disburse to the next committee-approved student cases in FIFO order.
                            </p>
                          </div>
                        ) : (
                          <table className="cc-dapp-alloc-table">
                            <thead>
                              <tr>
                                <th scope="col">Case number</th>
                                <th scope="col">Need category</th>
                                <th scope="col">State</th>
                                <th scope="col">Amount</th>
                                <th scope="col">Allocated on</th>
                              </tr>
                            </thead>
                            <tbody>
                              {lot.allocations.map((alloc) => (
                                <tr key={alloc.id}>
                                  <td>
                                    <strong>{alloc.caseNumber}</strong>
                                    {alloc.justification && (
                                      <p className="cc-registry-muted cc-truncate-note">
                                        &ldquo;{alloc.justification}&rdquo;
                                      </p>
                                    )}
                                  </td>
                                  <td>
                                    <span className="cc-cases-cat">{alloc.needCategory}</span>
                                  </td>
                                  <td>
                                    <span className="cc-status-pill cc-status-pill--active">
                                      {alloc.state}
                                    </span>
                                  </td>
                                  <td className="cc-pharmacy-num">
                                    {formatMinorKes(alloc.amountMinor)}
                                  </td>
                                  <td>
                                    {new Date(alloc.allocatedAt).toLocaleDateString()}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: Link an Existing Donation Receipt */}
      {activeTab === 'CLAIM' && (
        <section className="cc-policy-card" aria-labelledby="dapp-claim-heading">
          <div className="cc-inv-card__head">
            <span className="cc-inv-card__icon" aria-hidden="true">
              <Link2 size={18} strokeWidth={1.9} />
            </span>
            <div>
              <p className="section-kicker">Consolidate impact</p>
              <h2 id="dapp-claim-heading">Link an existing donation receipt</h2>
              <p className="cc-policy-card__sub">
                Made a contribution via M-Pesa Paybill, bank wire, or campus goods drop-off before signing in? Enter your receipt code to attach it to your account and consolidate your tier badges.
              </p>
            </div>
          </div>

          {claimSuccess && (
            <div role="status" className="cc-notice cc-notice--success">
              <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
              <p>{claimSuccess}</p>
            </div>
          )}

          {claimError && (
            <div role="alert" className="cc-notice cc-notice--danger">
              <AlertCircle size={18} strokeWidth={2} aria-hidden="true" />
              <p>{claimError}</p>
            </div>
          )}

          <form onSubmit={handleClaimSubmit} className="cc-inv-form cc-claim-grid-form" noValidate>
            <div className="cc-policy-field">
              <label htmlFor="dapp-claim-receipt">Receipt code</label>
              <input
                id="dapp-claim-receipt"
                type="text"
                required
                placeholder="e.g. MRC-C18CC465C2E10C03"
                value={claimReceiptCode}
                onChange={(e) => setClaimReceiptCode(e.target.value)}
                className="font-mono uppercase"
              />
            </div>

            <div className="cc-policy-field">
              <label htmlFor="dapp-claim-identity">
                Phone, email, or bank reference (verification)
              </label>
              <input
                id="dapp-claim-identity"
                type="text"
                placeholder="Phone, email, or bank deposit ref"
                value={claimDonorIdentity}
                onChange={(e) => setClaimDonorIdentity(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="cc-btn cc-btn--primary"
              disabled={claimMutation.isPending || !claimReceiptCode.trim()}
            >
              <FileCheck2 size={15} aria-hidden="true" />
              <span>{claimMutation.isPending ? 'Linking receipt…' : 'Link to account'}</span>
            </button>
          </form>
        </section>
      )}

      {/* Tab 3: Recognition & Privacy Settings */}
      {activeTab === 'SETTINGS' && (
        <section className="cc-policy-card" aria-labelledby="dapp-settings-heading">
          <div className="cc-policy-card__head">
            <div>
              <p className="section-kicker">KDPA 2019 data protection</p>
              <h2 id="dapp-settings-heading">Recognition wall visibility</h2>
              <p className="cc-policy-card__sub">
                Control how you are recognized on the public Supporter Wall. Contribution amounts and timestamps always remain strictly private to your donor account.
              </p>
            </div>
            <Link to="/wall" className="cc-btn cc-btn--secondary cc-btn--sm">
              <ExternalLink size={13} aria-hidden="true" />
              <span>View public wall</span>
            </Link>
          </div>

          {settingsSuccess && (
            <div role="status" className="cc-notice cc-notice--success">
              <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
              <p>Privacy and recognition preferences saved successfully!</p>
            </div>
          )}

          {settingsError && (
            <div role="alert" className="cc-notice cc-notice--danger">
              <AlertCircle size={18} strokeWidth={2} aria-hidden="true" />
              <p>{settingsError}</p>
            </div>
          )}

          <form onSubmit={handleSettingsSubmit} className="cc-account-form-fields" noValidate>
            <fieldset className="cc-account-fieldset">
              <legend className="cc-section-label">Wall display identity</legend>
              <div className="cc-identity-modes">
                <label className={displayMode === 'ANONYMOUS' ? 'is-selected' : ''}>
                  <input
                    type="radio"
                    name="displayMode"
                    value="ANONYMOUS"
                    checked={displayMode === 'ANONYMOUS'}
                    onChange={() => setDisplayMode('ANONYMOUS')}
                  />
                  <div>
                    <strong>Anonymous Supporter</strong>
                    <small>Never display my name or handle on public boards.</small>
                  </div>
                </label>

                <label className={displayMode === 'ALIAS' ? 'is-selected' : ''}>
                  <input
                    type="radio"
                    name="displayMode"
                    value="ALIAS"
                    checked={displayMode === 'ALIAS'}
                    onChange={() => setDisplayMode('ALIAS')}
                  />
                  <div>
                    <strong>Pseudonym Alias</strong>
                    <small>Show a custom handle (e.g. Gentle-Acacia-2029) without revealing personal details.</small>
                  </div>
                </label>

                <label className={displayMode === 'NAMED' ? 'is-selected' : ''}>
                  <input
                    type="radio"
                    name="displayMode"
                    value="NAMED"
                    checked={displayMode === 'NAMED'}
                    onChange={() => setDisplayMode('NAMED')}
                  />
                  <div>
                    <strong>Confirmed Name</strong>
                    <small>Display your verified name ({dashboard?.settings?.confirmedName || user?.name || 'Verified Donor'}).</small>
                  </div>
                </label>
              </div>
            </fieldset>

            {displayMode === 'ALIAS' && (
              <div className="cc-policy-field">
                <label htmlFor="dapp-custom-alias">Custom pseudonym handle</label>
                <input
                  id="dapp-custom-alias"
                  type="text"
                  placeholder="e.g. Wise-Weaver-4040"
                  value={customAlias}
                  onChange={(e) => setCustomAlias(e.target.value)}
                  maxLength={50}
                />
                <span className="cc-policy-stat__sub">
                  Subject to automated decency and non-impersonation policy screening.
                </span>
              </div>
            )}

            <label className="cc-account-checkbox">
              <input
                type="checkbox"
                checked={showBadge}
                onChange={(e) => setShowBadge(e.target.checked)}
              />
              <span>Show my milestone tier badge (e.g. Silver Supporter) publicly on the wall</span>
            </label>

            <div className="cc-account-actions">
              <button
                type="submit"
                className="cc-btn cc-btn--primary"
                disabled={settingsMutation.isPending}
              >
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>{settingsMutation.isPending ? 'Saving preferences…' : 'Save privacy preferences'}</span>
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
}

export default DonorPortalPage;
