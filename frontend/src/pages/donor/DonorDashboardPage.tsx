import { Link } from 'react-router-dom';
import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  HandHeart,
  Link2,
  Package,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { donorIdentityApi } from '../../features/donorIdentity/services/donorIdentity.api';
import { moneyDonationsApi } from '../../features/moneyDonations/services/moneyDonations.api';
import { recognitionApi } from '../../features/recognitionTiers/services/recognition.api';
import { DonationStatus } from '../../features/moneyDonations/components/DonationStatus';
import { TierBadge } from '../../features/recognitionTiers/components/TierBadge';
import { getErrorMessage } from '../../services/errorMapper';

interface LotAllocationItem {
  id: string;
  amountMinor: string;
  allocatedAt: string;
  caseNumber: string;
  needCategory: string;
  state: string;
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
  profile?: {
    id: string;
    publicAlias?: string | null;
    displayNameMode?: string;
    publicListed?: boolean;
    recognitionTier?: string | null;
    moneyContribution?: string | number;
    goodsContribution?: string | number;
    totalContribution?: string | number;
  };
  summary?: {
    totalDonatedMinor?: string;
    totalAllocatedMinor?: string;
    totalRemainingMinor?: string;
    lotsCount?: number;
    casesSupportedCount?: number;
    activeTrackingCount?: number;
    verifiedReceiptsCount?: number;
    moneyDonationCount?: number;
  };
  lots?: DonorLotItem[];
  badges?: DonorBadgeItem[];
  nextTier?: {
    tier: string;
    targetMinor: number;
    remainingMinor: number;
    progressPercent: number;
  } | null;
  settings?: {
    displayMode?: 'ANONYMOUS' | 'ALIAS' | 'NAMED';
    publicAlias?: string | null;
    confirmedName?: string | null;
    publicListed?: boolean;
  };
}

interface RecognitionMinePayload {
  moneyContribution?: string | number;
  goodsContribution?: string | number;
  totalContribution?: string | number;
  recognitionTier?: string | null;
  nextTier?: {
    code: string;
    remainingValue?: string | number;
  } | null;
}

interface RecentDonationItem {
  id: string;
  amount: string | number;
  channel: string;
  purpose: string;
  status: string;
  createdAt: string;
  receipt?: { receiptNumber?: string | null } | null;
}

interface RecentDonationsResponse {
  items?: RecentDonationItem[];
}

const PENDING_STATUSES = new Set(['CREATED', 'PAYMENT_REQUESTED', 'PROVIDER_PENDING']);
const CONFIRMED_STATUSES = new Set(['CONFIRMED', 'RECONCILED']);

const formatKes = (amount: unknown): string => {
  const numeric = Number(amount ?? 0);
  if (!Number.isFinite(numeric)) return 'KES 0';
  return `KES ${numeric.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
};

const formatMinorKes = (minor: unknown): string => formatKes(Number(minor ?? 0) / 100);

function displayModeLabel(mode?: string): string {
  if (mode === 'NAMED') return 'Named';
  if (mode === 'ALIAS') return 'Public alias';
  return 'Anonymous';
}

export function DonorDashboardPage() {
  const queryClient = useQueryClient();

  const [receiptCode, setReceiptCode] = useState('');
  const [donorIdentity, setDonorIdentity] = useState('');
  const [banner, setBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const recentDonationsQuery = useQuery<RecentDonationsResponse>({
    queryKey: ['donor-recent-donations'],
    queryFn: async () => (await moneyDonationsApi.listMine('?pageSize=6')) as RecentDonationsResponse,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      const hasPending = items.some((d) => PENDING_STATUSES.has(d.status));
      return hasPending ? 10_000 : 30_000;
    },
    staleTime: 10_000,
  });

  const donations = useMemo(
    () => recentDonationsQuery.data?.items ?? [],
    [recentDonationsQuery.data]
  );

  const hasPendingRecent = useMemo(
    () => donations.some((d) => PENDING_STATUSES.has(d.status)),
    [donations]
  );

  const dashboardQuery = useQuery<DonorDashboardPayload>({
    queryKey: ['donor-dashboard'],
    queryFn: async () => (await donorIdentityApi.dashboard()) as DonorDashboardPayload,
    refetchOnWindowFocus: true,
    refetchInterval: hasPendingRecent ? 10_000 : 30_000,
    staleTime: 10_000,
  });

  const recognitionQuery = useQuery<RecognitionMinePayload>({
    queryKey: ['donor-recognition'],
    queryFn: async () => (await recognitionApi.mine()) as RecognitionMinePayload,
    refetchOnWindowFocus: true,
    refetchInterval: hasPendingRecent ? 10_000 : 30_000,
    staleTime: 10_000,
  });

  const dashboard = dashboardQuery.data;
  const recognition = recognitionQuery.data;

  const fallbackTotals = useMemo(
    () =>
      donations.reduce(
        (acc, donation) => ({
          confirmed:
            acc.confirmed +
            (CONFIRMED_STATUSES.has(donation.status) ? Number(donation.amount ?? 0) : 0),
          active: acc.active + (PENDING_STATUSES.has(donation.status) ? 1 : 0),
          receipts: acc.receipts + (donation.receipt?.receiptNumber ? 1 : 0),
        }),
        { confirmed: 0, active: 0, receipts: 0 }
      ),
    [donations]
  );

  const totalContribution = Number(
    recognition?.totalContribution ??
      dashboard?.profile?.totalContribution ??
      fallbackTotals.confirmed
  );
  const moneyContribution = Number(
    recognition?.moneyContribution ??
      dashboard?.profile?.moneyContribution ??
      fallbackTotals.confirmed
  );
  const goodsContribution = Number(
    recognition?.goodsContribution ?? dashboard?.profile?.goodsContribution ?? 0
  );

  const currentTier =
    recognition?.recognitionTier ?? dashboard?.profile?.recognitionTier ?? null;

  const activeTrackingCount =
    typeof dashboard?.summary?.activeTrackingCount === 'number'
      ? dashboard.summary.activeTrackingCount
      : fallbackTotals.active;

  const verifiedReceiptsCount =
    typeof dashboard?.summary?.verifiedReceiptsCount === 'number'
      ? dashboard.summary.verifiedReceiptsCount
      : fallbackTotals.receipts;

  const lots = dashboard?.lots ?? [];
  const badges = dashboard?.badges ?? [];
  const casesSupportedCount = dashboard?.summary?.casesSupportedCount ?? 0;
  const totalAllocatedMinor = dashboard?.summary?.totalAllocatedMinor ?? '0';
  const totalRemainingMinor = dashboard?.summary?.totalRemainingMinor ?? '0';

  const displayMode = dashboard?.settings?.displayMode ?? 'ANONYMOUS';
  const publicAlias = dashboard?.settings?.publicAlias ?? dashboard?.profile?.publicAlias ?? null;

  // Next tier progress prefers institutional recognition progress when present, else badge thresholds
  const tierProgress = useMemo(() => {
    if (recognition?.nextTier) {
      const remaining = Math.max(0, Number(recognition.nextTier.remainingValue ?? 0));
      const target = totalContribution + remaining;
      const percent = target > 0 ? Math.min(100, Math.round((totalContribution / target) * 100)) : 0;
      return {
        nextLabel: recognition.nextTier.code,
        remainingText: `${formatKes(remaining)} remaining`,
        percent,
      };
    }
    if (dashboard?.nextTier) {
      return {
        nextLabel: dashboard.nextTier.tier,
        remainingText: `${formatMinorKes(dashboard.nextTier.remainingMinor)} remaining`,
        percent: Math.min(100, Math.max(0, dashboard.nextTier.progressPercent)),
      };
    }
    return null;
  }, [recognition, dashboard, totalContribution]);

  const isRefreshing =
    dashboardQuery.isFetching || recognitionQuery.isFetching || recentDonationsQuery.isFetching;

  const loadError =
    dashboardQuery.isError && recentDonationsQuery.isError
      ? getErrorMessage(dashboardQuery.error, 'Unable to load donor dashboard.')
      : null;

  const handleRefresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['donor-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['donor-recognition'] }),
      queryClient.invalidateQueries({ queryKey: ['donor-recent-donations'] }),
    ]);
  };

  const claimMutation = useMutation({
    mutationFn: async (payload: { receiptCode: string; donorIdentity?: string }) =>
      (await donorIdentityApi.claimReceipt(payload)) as { message?: string; receiptCode?: string },
    onSuccess: async (res) => {
      setReceiptCode('');
      setDonorIdentity('');
      setBanner({
        type: 'ok',
        text: res.message || `Receipt ${res.receiptCode ?? ''} linked to your donor account.`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['donor-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['donor-recognition'] }),
        queryClient.invalidateQueries({ queryKey: ['donor-recent-donations'] }),
      ]);
    },
    onError: (cause: unknown) => {
      setBanner({
        type: 'error',
        text: getErrorMessage(cause, 'Could not claim this receipt code.'),
      });
    },
  });

  const handleClaimSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanedCode = receiptCode.trim().toUpperCase();
    if (!cleanedCode) return;
    setBanner(null);
    claimMutation.mutate({
      receiptCode: cleanedCode,
      donorIdentity: donorIdentity.trim() || undefined,
    });
  };

  return (
    <main className="portal-page donor-page access-workspace donor-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Donor account</p>
          <h1>Make support count.</h1>
          <p className="cc-policy-lead">
            Track confirmed money and verified goods contributions, FIFO campus impact, receipts, and public recognition privacy in one place.
          </p>
        </div>

        <div className="cc-donor-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{isRefreshing ? 'Syncing…' : 'Refresh'}</span>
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

      {(banner || loadError) && (
        <div
          role={banner?.type === 'error' || loadError ? 'alert' : 'status'}
          className={`cc-notice ${
            banner?.type === 'error' || loadError ? 'cc-notice--danger' : 'cc-notice--success'
          } cc-access-banner`}
        >
          {banner?.type === 'error' || loadError ? (
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          )}
          <p>{banner?.text ?? loadError}</p>
          {banner && (
            <button
              type="button"
              className="cc-icon-btn cc-access-banner__close"
              aria-label="Dismiss notice"
              onClick={() => setBanner(null)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <section className="cc-donor-summary" aria-label="Donor account summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Confirmed contribution value</span>
            <Sparkles size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{formatKes(totalContribution)}</strong>
          <p className="cc-policy-stat__sub">
            Money {formatKes(moneyContribution)} · Verified goods {formatKes(goodsContribution)}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Recognition tier</span>
            <Award size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <div className="cc-donor-tier-row">
            {currentTier && currentTier !== 'UNRANKED' ? (
              <TierBadge tier={currentTier} />
            ) : (
              <strong className="cc-policy-stat__value">Starter</strong>
            )}
            {badges.length > 0 && (
              <span className="cc-donor-badge-count">
                {badges.length} badge{badges.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
          {tierProgress ? (
            <div className="cc-donor-progress-wrap">
              <progress
                className="cc-donor-progress"
                max={100}
                value={tierProgress.percent}
                aria-label={`Progress toward ${tierProgress.nextLabel} tier`}
              >
                {tierProgress.percent}%
              </progress>
              <p className="cc-policy-stat__sub">
                Next: <strong>{tierProgress.nextLabel}</strong> · {tierProgress.remainingText}
              </p>
            </div>
          ) : (
            <p className="cc-policy-stat__sub">
              Progress updates automatically from verified contributions.
            </p>
          )}
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Active tracking records</span>
            <Receipt size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{activeTrackingCount}</strong>
          <p className="cc-policy-stat__sub">
            {verifiedReceiptsCount} verified receipt{verifiedReceiptsCount === 1 ? '' : 's'} available
            {hasPendingRecent || activeTrackingCount > 0 ? ' · Live sync active' : ''}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Public identity</span>
            {displayMode === 'ANONYMOUS' ? (
              <EyeOff size={16} strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <Eye size={16} strokeWidth={1.9} aria-hidden="true" />
            )}
          </div>
          <strong className="cc-policy-stat__value">{displayModeLabel(displayMode)}</strong>
          <p className="cc-policy-stat__sub">
            {displayMode === 'ANONYMOUS'
              ? 'Hidden from public wall by default.'
              : publicAlias
                ? `Shown as ${publicAlias}.`
                : 'Opted in to public recognition.'}{' '}
            <Link to="/donor/account?section=identity" className="cc-link">
              Manage privacy
            </Link>
          </p>
        </article>
      </section>

      <div className="cc-donor-workspace-grid">
        <section className="cc-policy-card" aria-labelledby="donor-impact-title">
          <div className="cc-policy-card__head">
            <div>
              <h2 id="donor-impact-title">Impact &amp; FIFO lot allocation</h2>
              <p className="cc-policy-card__sub">
                Pooled donations are allocated in FIFO order to anonymized campus need categories; student identities are never exposed.
              </p>
            </div>
            <Link to="/trace" className="cc-btn cc-btn--secondary cc-btn--sm">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>Trace on chain</span>
            </Link>
          </div>

          <div className="cc-donor-impact-metrics">
            <div className="cc-donor-mini-stat">
              <span>Cases supported</span>
              <strong>{casesSupportedCount}</strong>
            </div>
            <div className="cc-donor-mini-stat">
              <span>Allocated to cases</span>
              <strong>{formatMinorKes(totalAllocatedMinor)}</strong>
            </div>
            <div className="cc-donor-mini-stat">
              <span>Remaining in pool</span>
              <strong>{formatMinorKes(totalRemainingMinor)}</strong>
            </div>
          </div>

          {dashboardQuery.isLoading ? (
            <p className="cc-registry-muted">Loading FIFO lot allocations…</p>
          ) : lots.length === 0 ? (
            <div className="cc-donor-empty-inline">
              <p>
                No anchored donation lots linked to your account yet. Confirmed donations and claimed receipts appear here with live on-chain verification links.
              </p>
            </div>
          ) : (
            <ul className="cc-donor-lot-list">
              {lots.slice(0, 4).map((lot) => (
                <li key={lot.id} className="cc-donor-lot-item">
                  <div className="cc-donor-lot-item__head">
                    <div>
                      <strong className="cc-cases-ref">{lot.receiptCode}</strong>
                      <span className="cc-donor-lot-meta">
                        {lot.channel} · {formatMinorKes(lot.totalAmountMinor)}
                        {lot.earmark ? ` · ${lot.earmark}` : ''}
                      </span>
                    </div>
                    <div className="cc-donor-lot-links">
                      <Link
                        to={`/trace?receipt=${encodeURIComponent(lot.receiptCode)}`}
                        className="cc-link"
                      >
                        Verify
                        <ExternalLink size={12} aria-hidden="true" />
                      </Link>
                      <a
                        href={`/api/v1/public/certificate/${encodeURIComponent(lot.receiptCode)}?format=pdf`}
                        target="_blank"
                        rel="noreferrer"
                        className="cc-link"
                      >
                        Certificate (PDF)
                      </a>
                    </div>
                  </div>
                  {lot.allocations.length > 0 ? (
                    <div className="cc-donor-alloc-pills">
                      {lot.allocations.slice(0, 3).map((alloc) => (
                        <span key={alloc.id} className="cc-cases-cat">
                          {alloc.needCategory} · {formatMinorKes(alloc.amountMinor)}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="cc-donor-lot-pooled">
                      Pooled and awaiting next committee-approved FIFO disbursement.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="cc-policy-card" aria-labelledby="donor-claim-title">
          <div className="cc-inv-card__head">
            <span className="cc-inv-card__icon" aria-hidden="true">
              <Link2 size={18} strokeWidth={1.9} />
            </span>
            <div>
              <h2 id="donor-claim-title">Claim a donation receipt</h2>
              <p className="cc-policy-card__sub">
                Link an M-Pesa Paybill, bank transfer, or campus drop-off receipt code (<code>MRC-...</code>) to consolidate your impact and badges.
              </p>
            </div>
          </div>

          <form noValidate onSubmit={handleClaimSubmit} className="cc-inv-form">
            <div className="cc-policy-field">
              <label htmlFor="donor-claim-receipt">Receipt code</label>
              <input
                id="donor-claim-receipt"
                type="text"
                value={receiptCode}
                onChange={(e) => setReceiptCode(e.target.value)}
                placeholder="e.g. MRC-C18CC465C2E10C03"
                required
              />
            </div>

            <div className="cc-policy-field">
              <label htmlFor="donor-claim-identity">
                Phone, email, or bank reference (if donated outside this account)
              </label>
              <input
                id="donor-claim-identity"
                type="text"
                value={donorIdentity}
                onChange={(e) => setDonorIdentity(e.target.value)}
                placeholder="Optional verification reference"
              />
            </div>

            <button
              type="submit"
              className="cc-btn cc-btn--primary cc-btn--block"
              disabled={claimMutation.isPending || !receiptCode.trim()}
            >
              <FileCheck2 size={15} aria-hidden="true" />
              <span>{claimMutation.isPending ? 'Claiming receipt…' : 'Claim & link receipt'}</span>
            </button>
          </form>

          <div className="cc-donor-quick-links" aria-label="Donor quick links">
            <Link to="/donor/dapp" className="cc-donor-quick-link">
              <Award size={15} aria-hidden="true" />
              <span>Badges &amp; certificates</span>
            </Link>
            <Link to="/wall" className="cc-donor-quick-link">
              <Sparkles size={15} aria-hidden="true" />
              <span>Recognition wall</span>
            </Link>
            <Link to="/donor/account?section=identity" className="cc-donor-quick-link">
              <Eye size={15} aria-hidden="true" />
              <span>Privacy settings</span>
            </Link>
          </div>
        </section>
      </div>

      <section className="cc-policy-card" aria-labelledby="recent-donations-heading">
        <div className="cc-policy-card__head">
          <div>
            <p className="section-kicker">Private donor record</p>
            <h2 id="recent-donations-heading">Recent contributions</h2>
          </div>
          <Link className="cc-btn cc-btn--secondary cc-btn--sm" to="/donor/donations">
            View all records
          </Link>
        </div>

        {recentDonationsQuery.isLoading ? (
          <p className="cc-registry-muted">Loading recent contributions…</p>
        ) : recentDonationsQuery.isError ? (
          <div role="alert" className="cc-notice cc-notice--danger">
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
            <p>{getErrorMessage(recentDonationsQuery.error, 'Unable to load recent contributions.')}</p>
          </div>
        ) : donations.length === 0 ? (
          <div className="cc-cases-empty">
            <span className="cc-empty__icon" aria-hidden="true">
              <HandHeart size={22} strokeWidth={1.6} />
            </span>
            <h3>No contributions recorded yet</h3>
            <p>
              Start a monetary donation or declare physical goods to generate your private tracking records and receipts.
            </p>
            <Link to="/donor/donate" className="cc-btn cc-btn--primary cc-btn--sm">
              Make your first donation
            </Link>
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="recent-donations-heading"
            className="cc-responsive-table-wrap"
          >
            <table className="cc-responsive-table cc-donor-contrib-table">
              <caption className="cc-sr-only">Recent private donor contributions</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Payment method</th>
                  <th scope="col">Purpose</th>
                  <th scope="col">Status</th>
                  <th scope="col">Receipt</th>
                </tr>
              </thead>
              <tbody>
                {donations.map((donation) => (
                  <tr key={donation.id}>
                    <th scope="row">
                      <Link to={`/donor/donations/${donation.id}`} className="cc-link">
                        <time dateTime={donation.createdAt}>
                          {new Date(donation.createdAt).toLocaleDateString()}
                        </time>
                      </Link>
                    </th>
                    <td className="cc-pharmacy-num">{formatKes(donation.amount)}</td>
                    <td>{donation.channel.replaceAll('_', ' ')}</td>
                    <td>
                      <span className="cc-cases-cat">{donation.purpose.replaceAll('_', ' ')}</span>
                    </td>
                    <td>
                      <DonationStatus status={donation.status} />
                    </td>
                    <td>
                      {donation.receipt?.receiptNumber ? (
                        <Link
                          to={`/trace?receipt=${encodeURIComponent(donation.receipt.receiptNumber)}`}
                          className="cc-link cc-donor-receipt-link"
                        >
                          <code>{donation.receipt.receiptNumber}</code>
                        </Link>
                      ) : (
                        <span className="cc-pharmacy-muted">Pending</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
