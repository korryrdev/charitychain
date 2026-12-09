import { Link } from 'react-router-dom';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileBarChart2,
  HandCoins,
  History,
  Inbox,
  KeyRound,
  Package,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { usePermissions } from '../../features/authorization/hooks/usePermissions';
import { approvalsApi } from '../../features/committeeApprovals/services/approvals.api';
import {
  formatApplicationRequest,
  formatSupportType,
  type RequestedGoodsItem,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { getErrorMessage } from '../../services/errorMapper';

interface CommitteeMembership {
  id: string;
  seat: string;
  status: string;
  user?: {
    id: string;
    name: string;
    email: string;
  };
}

interface CommitteeQueueItem {
  id: string;
  reference: string;
  type: string;
  status: string;
  requestedAmount: string | number;
  requestedItems?: RequestedGoodsItem[];
  submittedAt?: string | null;
  createdAt?: string;
  student?: {
    fullName?: string;
    registrationNumber?: string;
  };
  semester?: {
    code: string;
  };
  committeeQuorum?: {
    threshold: number;
    approvals: number;
    declines: number;
    outcome: 'APPROVED' | 'DECLINED' | 'OPEN';
  } | null;
}

type QueueCategoryTab = 'ALL' | 'CASH' | 'GOODS';

const SEATS = ['CHAIRPERSON', 'TREASURER', 'SECRETARY'] as const;
const SEAT_LABELS: Record<string, string> = {
  CHAIRPERSON: 'Committee member 1',
  TREASURER: 'Committee member 2',
  SECRETARY: 'Committee member 3',
};

const ACTIONABLE_STATUSES = new Set([
  'SUBMITTED',
  'VETTING',
  'MANUAL_REVIEW',
  'VERIFIED',
  'AWAITING_APPROVALS',
]);

const initialsFor = (name?: string): string => {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
};

const formatDate = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

export function CommitteeDashboardPage() {
  const { hasAnyPermission } = usePermissions();
  const [membership, setMembership] = useState<CommitteeMembership | null>(null);
  const [members, setMembers] = useState<CommitteeMembership[]>([]);
  const [applications, setApplications] = useState<CommitteeQueueItem[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<QueueCategoryTab>('ALL');
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const canClaimSeat = hasAnyPermission(['application:approve', 'committee:manage']);

  const refresh = useCallback(() => {
    setReloadKey((count) => count + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.allSettled([
      approvalsApi.me(),
      approvalsApi.queue({ pageSize: 100 }),
      approvalsApi.members(),
    ])
      .then(([meResult, queueResult, membersResult]) => {
        if (!active) return;
        if (meResult.status === 'fulfilled') {
          setMembership((meResult.value as { membership?: CommitteeMembership | null }).membership ?? null);
        }
        if (queueResult.status === 'fulfilled') {
          const all = ((queueResult.value as { items?: CommitteeQueueItem[] }).items ?? []).filter(
            (item) => item.status !== 'DRAFT' && item.status !== 'CANCELLED'
          );
          setApplications(all);
        } else {
          setError(getErrorMessage(queueResult.reason, 'Failed to load committee queue.'));
        }
        if (membersResult.status === 'fulfilled') {
          setMembers((membersResult.value as { memberships?: CommitteeMembership[] }).memberships ?? []);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const handleClaimSeat = async () => {
    setClaiming(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = (await approvalsApi.claimSeat()) as { membership?: CommitteeMembership };
      if (response.membership) {
        setMembership(response.membership);
        setStatusMessage(
          `Signatory seat activated: ${SEAT_LABELS[response.membership.seat] ?? 'Committee member'}.`
        );
      }
      refresh();
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Could not activate a committee signatory seat.'));
    } finally {
      setClaiming(false);
    }
  };

  const metrics = useMemo(() => {
    const pendingInitial = applications.filter((a) =>
      ['MANUAL_REVIEW', 'SUBMITTED', 'VETTING', 'VERIFIED'].includes(a.status)
    );
    const awaitingApprovals = applications.filter((a) => a.status === 'AWAITING_APPROVALS');
    const approved = applications.filter((a) =>
      ['APPROVED', 'DISBURSEMENT_PENDING', 'FUNDED'].includes(a.status)
    );
    const declined = applications.filter((a) => ['DECLINED', 'REJECTED'].includes(a.status));
    const actionable = applications.filter((a) => ACTIONABLE_STATUSES.has(a.status));

    const actionableCash = actionable.filter((a) => a.type.toUpperCase() !== 'GOODS').length;
    const actionableGoods = actionable.filter((a) => a.type.toUpperCase() === 'GOODS').length;
    const approvedCashTotal = approved
      .filter((a) => a.type.toUpperCase() !== 'GOODS')
      .reduce((sum, a) => sum + Number(a.requestedAmount ?? 0), 0);
    const approvedGoodsCount = approved.filter((a) => a.type.toUpperCase() === 'GOODS').length;

    return {
      actionable,
      actionableCash,
      actionableGoods,
      pendingInitialCount: pendingInitial.length,
      awaitingApprovalsCount: awaitingApprovals.length,
      approvedCount: approved.length,
      approvedCashTotal,
      approvedGoodsCount,
      declinedCount: declined.length,
    };
  }, [applications]);

  const visibleActionable = useMemo(() => {
    if (categoryFilter === 'CASH') {
      return metrics.actionable.filter((a) => a.type.toUpperCase() !== 'GOODS');
    }
    if (categoryFilter === 'GOODS') {
      return metrics.actionable.filter((a) => a.type.toUpperCase() === 'GOODS');
    }
    return metrics.actionable;
  }, [metrics.actionable, categoryFilter]);

  const activeBySeat = useMemo(() => {
    const map = new Map<string, CommitteeMembership>();
    for (const item of members) {
      if (item.status === 'ACTIVE') map.set(item.seat, item);
    }
    return map;
  }, [members]);

  const hasOpenSeat = SEATS.some((seat) => !activeBySeat.has(seat));
  const activeSeatsCount = SEATS.filter((seat) => activeBySeat.has(seat)).length;

  return (
    <main className="portal-page committee-page committee-dashboard-page">
      <header className="cq-header">
        <div className="cq-header__copy">
          <p className="section-kicker">Committee workspace</p>
          <h1>Evidence-led 2-of-3 committee governance.</h1>
          <p className="cq-header__lead">
            Review student financial and physical goods requests, inspect verified institutional records, and track independent 2-of-3 quorum outcomes.
          </p>
        </div>

        <div className="cd-header-actions">
          <Link to="/committee/review" className="primary-button cd-btn">
            <ClipboardCheck size={15} aria-hidden="true" />
            <span>Open review queue</span>
          </Link>
          <Link to="/committee/reports" className="secondary-button cd-btn">
            <FileBarChart2 size={15} aria-hidden="true" />
            <span>Committee reports</span>
          </Link>
          <button
            type="button"
            className="secondary-button cd-btn"
            onClick={refresh}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'cq-spin' : undefined} aria-hidden="true" />
            <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
      </header>

      {membership ? (
        <div className="cd-seat-banner" role="status">
          <span className="cd-seat-banner__icon" aria-hidden="true">
            <UserCheck size={17} />
          </span>
          <div className="cd-seat-banner__copy">
            <strong>
              Active committee reviewer · {SEAT_LABELS[membership.seat] ?? 'Committee member'}
            </strong>
            <span>
              Status: {membership.status} · Independent 2-of-3 voting enabled across cash and physical goods applications.
            </span>
          </div>
          <span className="cd-seat-banner__pill">{activeSeatsCount} / 3 seats active</span>
        </div>
      ) : (
        !loading &&
        canClaimSeat && (
          <div className="cd-claim-banner" role="status">
            <div className="cd-claim-banner__copy">
              <AlertTriangle size={18} aria-hidden="true" />
              <div>
                <strong>Activate your committee reviewer seat</strong>
                <p>
                  You do not currently hold an active signatory seat. Activate an open seat to cast independent two-of-three approval decisions.
                </p>
              </div>
            </div>
            {hasOpenSeat && (
              <button
                type="button"
                className="primary-button"
                disabled={claiming}
                onClick={() => void handleClaimSeat()}
              >
                {claiming ? 'Activating…' : 'Activate signatory seat'}
              </button>
            )}
          </div>
        )
      )}

      {statusMessage && (
        <div className="cr-banner cr-banner--success" role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}
      {error && (
        <div className="cr-banner cr-banner--danger" role="alert">
          <AlertTriangle size={17} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <section className="cd-kpi-grid" aria-label="Application queue summary">
        <article className="cd-kpi-card cd-kpi-card--primary">
          <div className="cd-kpi-card__head">
            <span>Needs initial review</span>
            <span className="cd-kpi-card__icon" aria-hidden="true">
              <ClipboardCheck size={16} />
            </span>
          </div>
          <strong>{metrics.pendingInitialCount}</strong>
          <small>
            {metrics.actionableCash} cash · {metrics.actionableGoods} physical goods active
          </small>
        </article>

        <article className="cd-kpi-card">
          <div className="cd-kpi-card__head">
            <span>Awaiting 2-of-3 votes</span>
            <span className="cd-kpi-card__icon is-info" aria-hidden="true">
              <Clock size={16} />
            </span>
          </div>
          <strong>{metrics.awaitingApprovalsCount}</strong>
          <small>Open rounds needing second matching vote</small>
        </article>

        <article className="cd-kpi-card">
          <div className="cd-kpi-card__head">
            <span>Approved / funded</span>
            <span className="cd-kpi-card__icon is-success" aria-hidden="true">
              <CheckCircle2 size={16} />
            </span>
          </div>
          <strong>{metrics.approvedCount}</strong>
          <small>
            KES {metrics.approvedCashTotal.toLocaleString()} cash
            {metrics.approvedGoodsCount > 0 ? ` · ${metrics.approvedGoodsCount} goods` : ''}
          </small>
        </article>

        <article className="cd-kpi-card">
          <div className="cd-kpi-card__head">
            <span>Declined / rejected</span>
            <span className="cd-kpi-card__icon is-danger" aria-hidden="true">
              <XCircle size={16} />
            </span>
          </div>
          <strong>{metrics.declinedCount}</strong>
          <small>Finalized by committee majority</small>
        </article>
      </section>

      <div className="cd-workspace-grid">
        <section className="cd-panel cd-panel--queue" aria-labelledby="cd-queue-heading">
          <div className="cd-panel__head">
            <div>
              <p className="section-kicker">Action queue</p>
              <h2 id="cd-queue-heading">Applications awaiting committee action</h2>
            </div>
            <Link to="/committee/review" className="cr-text-link">
              <span>View full queue ({metrics.actionable.length})</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>

          <div className="cd-filter-pills" role="group" aria-label="Filter pending queue by request type">
            {(
              [
                ['ALL', `All (${metrics.actionable.length})`],
                ['CASH', `Cash (${metrics.actionableCash})`],
                ['GOODS', `Physical goods (${metrics.actionableGoods})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`cd-filter-pill${categoryFilter === key ? ' is-active' : ''}`}
                aria-pressed={categoryFilter === key}
                onClick={() => setCategoryFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {loading && metrics.actionable.length === 0 ? (
            <div className="cd-empty">
              <p className="loading-state" role="status">
                Loading applications…
              </p>
            </div>
          ) : visibleActionable.length === 0 ? (
            <div className="cd-empty">
              <span className="cq-empty-card__icon" aria-hidden="true">
                <Inbox size={22} strokeWidth={1.7} />
              </span>
              <strong>
                {metrics.actionable.length === 0
                  ? 'All caught up'
                  : 'No matching applications in this category'}
              </strong>
              <p>
                {metrics.actionable.length === 0
                  ? 'No student applications are currently waiting for committee action.'
                  : 'Switch the filter pill above or open the full review queue to view other requests.'}
              </p>
            </div>
          ) : (
            <div className="cd-queue-list">
              {visibleActionable.slice(0, 7).map((application) => {
                const isGoods = application.type.toUpperCase() === 'GOODS';
                const quorum = application.committeeQuorum;
                return (
                  <Link
                    key={application.id}
                    to={`/committee/review/${application.id}`}
                    className="cd-queue-row"
                  >
                    <div className="cd-queue-row__id">
                      <div className="cd-queue-row__top">
                        <strong>CASE-{application.reference.slice(-8)}</strong>
                        <span
                          className={`cq-type-pill ${
                            isGoods ? 'cq-type-pill--goods' : 'cq-type-pill--cash'
                          }`}
                        >
                          {isGoods ? (
                            <Package size={12} aria-hidden="true" />
                          ) : (
                            <Wallet size={12} aria-hidden="true" />
                          )}
                          <span>{isGoods ? 'Physical goods' : formatSupportType(application.type)}</span>
                        </span>
                      </div>
                      {application.student?.fullName && (
                        <small className="cd-queue-row__student">
                          {application.student.fullName}
                          {application.student.registrationNumber
                            ? ` · ${application.student.registrationNumber}`
                            : ''}
                        </small>
                      )}
                    </div>

                    <div className="cd-queue-row__req">
                      <strong>{formatApplicationRequest(application)}</strong>
                      <small>
                        {application.semester?.code ?? 'Active semester'} ·{' '}
                        {formatDate(application.submittedAt ?? application.createdAt)}
                      </small>
                    </div>

                    <div className="cd-queue-row__status">
                      <span
                        className={`committee-status-pill committee-status-pill--${application.status.toLowerCase()}`}
                      >
                        {application.status.replaceAll('_', ' ')}
                      </span>
                      {quorum && (
                        <small>
                          {quorum.approvals}/{quorum.threshold} approved · {quorum.declines}/
                          {quorum.threshold} rejected
                        </small>
                      )}
                    </div>

                    <span className="cd-queue-row__go" aria-hidden="true">
                      <ArrowRight size={16} />
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        <aside className="cd-rail">
          <section className="cd-panel" aria-labelledby="cd-seats-heading">
            <div className="cd-panel__head">
              <div>
                <p className="section-kicker">2-of-3 quorum</p>
                <h2 id="cd-seats-heading">Committee reviewers</h2>
              </div>
              <span className="cd-count-chip">
                <Users size={13} aria-hidden="true" />
                <span>{activeSeatsCount} / 3</span>
              </span>
            </div>

            <div className="cd-member-list">
              {SEATS.map((seat, index) => {
                const holder = activeBySeat.get(seat);
                const isMe = Boolean(membership && membership.seat === seat);
                return (
                  <article key={seat} className={`cd-member-row${isMe ? ' is-me' : ''}`}>
                    <span className={`cd-avatar${holder ? ' is-active' : ''}`} aria-hidden="true">
                      {holder ? initialsFor(holder.user?.name) : index + 1}
                    </span>
                    <div className="cd-member-row__info">
                      <span className="cd-member-row__slot">
                        Committee member {index + 1}
                        {isMe ? ' (You)' : ''}
                      </span>
                      <strong>{holder?.user?.name ?? 'Open seat'}</strong>
                      <small>{holder?.user?.email ?? 'Unassigned'}</small>
                    </div>
                    <span
                      className={`cd-presence-pill ${holder ? 'is-active' : 'is-vacant'}`}
                    >
                      {holder ? 'Active' : 'Vacant'}
                    </span>
                  </article>
                );
              })}
            </div>

            <div className="cd-safeguard-box">
              <ShieldCheck size={16} aria-hidden="true" />
              <p>
                Two distinct matching votes finalize every cash or physical goods request. Every vote records its rationale and checked criteria.
              </p>
            </div>
          </section>

          <section className="cd-panel" aria-labelledby="cd-tools-heading">
            <div className="cd-panel__head">
              <div>
                <p className="section-kicker">Quick navigation</p>
                <h2 id="cd-tools-heading">Committee workspaces</h2>
              </div>
            </div>

            <nav className="cd-nav-list" aria-label="Committee workspaces">
              <Link to="/committee/reports" className="cd-nav-item cd-nav-item--featured">
                <span className="cd-nav-item__icon" aria-hidden="true">
                  <FileBarChart2 size={17} />
                </span>
                <div className="cd-nav-item__copy">
                  <strong>Committee reports</strong>
                  <small>Generate PDF &amp; CSV reports of all decisions</small>
                </div>
                <span className="cd-nav-badge is-accent">PDF / CSV</span>
              </Link>

              <Link to="/committee/review" className="cd-nav-item">
                <span className="cd-nav-item__icon" aria-hidden="true">
                  <ClipboardCheck size={17} />
                </span>
                <div className="cd-nav-item__copy">
                  <strong>Review queue</strong>
                  <small>Filter cash &amp; physical goods requests</small>
                </div>
                <span className="cd-nav-badge">{metrics.actionable.length}</span>
              </Link>

              <Link to="/committee/history" className="cd-nav-item">
                <span className="cd-nav-item__icon" aria-hidden="true">
                  <History size={17} />
                </span>
                <div className="cd-nav-item__copy">
                  <strong>Decision history</strong>
                  <small>Open and finalized approval rounds</small>
                </div>
                <span className="cd-nav-badge">
                  {metrics.awaitingApprovalsCount + metrics.approvedCount + metrics.declinedCount}
                </span>
              </Link>

              <Link to="/committee/commitments" className="cd-nav-item">
                <span className="cd-nav-item__icon" aria-hidden="true">
                  <HandCoins size={17} />
                </span>
                <div className="cd-nav-item__copy">
                  <strong>Funding commitments</strong>
                  <small>Approved cash &amp; goods allocations</small>
                </div>
                <span className="cd-nav-badge">{metrics.approvedCount}</span>
              </Link>

              <Link to="/committee/signing" className="cd-nav-item">
                <span className="cd-nav-item__icon" aria-hidden="true">
                  <KeyRound size={17} />
                </span>
                <div className="cd-nav-item__copy">
                  <strong>Web3 2-of-3 signing</strong>
                  <small>EIP-712 release authorizations</small>
                </div>
                <ArrowRight size={15} className="cd-nav-arrow" aria-hidden="true" />
              </Link>

              <Link to="/committee/recognition" className="cd-nav-item">
                <span className="cd-nav-item__icon" aria-hidden="true">
                  <Award size={17} />
                </span>
                <div className="cd-nav-item__copy">
                  <strong>Recognition &amp; badge tiers</strong>
                  <small>Moderate donor display preferences</small>
                </div>
                <ArrowRight size={15} className="cd-nav-arrow" aria-hidden="true" />
              </Link>
            </nav>
          </section>
        </aside>
      </div>
    </main>
  );
}
