import { Link } from 'react-router-dom';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Boxes,
  Check,
  CheckCircle2,
  ClipboardList,
  Coins,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  HeartHandshake,
  Network,
  Package,
  Plug,
  RefreshCw,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import {
  adminApi,
  type AdminReportFormat,
  type AdminReportType,
} from '../../features/administration/services/admin.api';
import {
  formatApplicationRequest,
  formatSupportType,
  type RequestedGoodsItem,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { getErrorMessage } from '../../services/errorMapper';

interface CommitteeDecisionCriterion {
  criterionId: string;
  title: string;
  category: string;
  checked: boolean;
  notes: string | null;
  checkedByName: string | null;
  checkedAt: string | null;
}

interface CommitteeDecisionSeat {
  seat: 'CHAIRPERSON' | 'TREASURER' | 'SECRETARY';
  seatLabel: string;
  memberName: string | null;
  assigned: boolean;
  status: 'APPROVE' | 'DECLINE' | 'PENDING';
  rationale: string | null;
  signedAt: string | null;
  criteriaEvaluated: Array<{
    criterionId: string;
    title: string;
    category: string;
    checked: boolean;
    notes?: string | null;
  }>;
}

interface CommitteeDecisionSummary {
  applicationId: string;
  reference: string;
  type: string;
  requestedAmount: number;
  requestedItems?: RequestedGoodsItem[];
  currency: string;
  status: string;
  semesterCode: string;
  student: {
    id: string;
    fullName: string;
    registrationNumber: string;
    programme: string;
  };
  decidedAction: string;
  decisionNote: string | null;
  decidedBy: string | null;
  decidedAt: string;
  checkedCount: number;
  totalCriteria: number;
  criteriaEvaluated: CommitteeDecisionCriterion[];
  quorum?: {
    threshold: number;
    totalSeats: number;
    approvals: number;
    declines: number;
    outcome: 'APPROVED' | 'DECLINED' | 'OPEN';
  };
  seats?: CommitteeDecisionSeat[];
  approvalRound: {
    status: string;
    threshold: number;
    approvals: number;
    declines: number;
    decisions: Array<{
      id: string;
      seat: string;
      signerName: string | null;
      decision: string;
      rationale: string;
      signedAt: string;
    }>;
  } | null;
}

interface RejectedDeclarationEscalation {
  id: string;
  referenceCode: string;
  donorName: string;
  donorEmail?: string | null;
  donorPhone: string;
  kind: string;
  lines: Array<{
    lineType: 'GOODS' | 'CASH';
    itemName: string;
    quantity: number;
    unit: string;
    declaredValue?: number | string | null;
  }>;
  rejectionReason: string;
  rejectedAt: string;
  rejectedBy: { id: string; name?: string | null; email?: string | null } | null;
  createdAt: string;
}

interface AdminOverview {
  users: number;
  activeStudents: number;
  applications: number;
  disbursements: number;
  goodsCollections: number;
  auditEvents: number;
  openAnomalies: number;
  availableInventoryUnits: number;
  confirmedMoneyDonations: number;
  confirmedMoneyValue: string | number;
  verifiedPhysicalDonations: number;
  malkiaCases?: number;
  donationLots?: number;
  pendingBankDeposits?: number;
  committeeDecisions?: CommitteeDecisionSummary[];
  rejectedDeclarationsCount?: number;
  rejectedDeclarations?: RejectedDeclarationEscalation[];
}

interface AdminDashboardState {
  loading: boolean;
  refreshing: boolean;
  overview: AdminOverview | null;
  error: string | null;
}

interface WorkspaceLinkItem {
  to: string;
  title: string;
  description: string;
  icon: typeof Users;
  badge?: (data: AdminOverview | null) => string | null;
}

const fmtCount = (value: number | string | null | undefined): string =>
  Number(value ?? 0).toLocaleString();

const plural = (count: number | undefined, singular: string, pluralWord = `${singular}s`): string =>
  `${fmtCount(count)} ${(count ?? 0) === 1 ? singular : pluralWord}`;

const WORKSPACES: ReadonlyArray<WorkspaceLinkItem> = [
  {
    to: '/admin/users',
    title: 'Users and access',
    description: 'Create accounts, assign exact permissions, suspend access, and retain responsibility.',
    icon: Users,
    badge: (d) => (d ? plural(d.users, 'account') : null),
  },
  {
    to: '/admin/policies',
    title: 'Eligibility criteria',
    description: 'Define the student funding criteria and thresholds the committee checks off during review.',
    icon: SlidersHorizontal,
  },
  {
    to: '/admin/university',
    title: 'University records',
    description: 'Inspect verified MUST student registry entries (CTxxx/xxxxxx/yy), academic status, and account links.',
    icon: GraduationCap,
    badge: (d) => (d ? `${fmtCount(d.activeStudents)} active` : null),
  },
  {
    to: '/admin/donor-identity',
    title: 'Donor identity reveal',
    description: 'Review masked donor references and perform audited justification-backed identity disclosures.',
    icon: Eye,
  },
  {
    to: '/admin/inventory',
    title: 'Goods and inventory',
    description: 'Configure accepted goods, collection limits, locations, and available stock.',
    icon: Boxes,
    badge: (d) => (d ? plural(d.availableInventoryUnits, 'unit') : null),
  },
  {
    to: '/admin/integrations',
    title: 'Payments and integrations',
    description: 'Monitor channels, callbacks, reconciliation, and operational provider health.',
    icon: Plug,
  },
  {
    to: '/admin/security',
    title: 'Audit and security',
    description: 'Review retained activity, incidents, access changes, and forensic safeguards.',
    icon: Shield,
    badge: (d) => (d && d.openAnomalies > 0 ? `${fmtCount(d.openAnomalies)} open` : null),
  },
  {
    to: '/app/cases',
    title: 'Malkia Web3 workspace',
    description: 'Manage student aid cases, 2-of-3 EIP-712 signing, bank deposits, fund flow DAG, and reports.',
    icon: Network,
    badge: (d) => (d && d.malkiaCases !== undefined ? plural(d.malkiaCases, 'case') : null),
  },
];

interface ReportCardItem {
  type: AdminReportType;
  title: string;
  description: string;
  icon: typeof BarChart3;
  tag: string;
  stat?: (data: AdminOverview | null) => string | null;
}

const ADMIN_REPORTS: ReadonlyArray<ReportCardItem> = [
  {
    type: 'overview',
    title: 'Executive system overview',
    description: 'Board-ready snapshot of confirmed donations, students supported, stock balances, accounts, and audit integrity.',
    icon: BarChart3,
    tag: 'Executive brief',
    stat: (d) => (d ? `${fmtCount(d.auditEvents)} events` : null),
  },
  {
    type: 'donations',
    title: 'Donations ledger',
    description: 'Confirmed M-Pesa/bank contributions and verified physical handovers honoring each donor privacy preference.',
    icon: Coins,
    tag: 'Financial ledger',
    stat: (d) => (d ? plural((d.confirmedMoneyDonations ?? 0) + (d.verifiedPhysicalDonations ?? 0), 'entry', 'entries') : null),
  },
  {
    type: 'applications',
    title: 'Applications & disbursements',
    description: 'Student assistance requests, committee approval stages, requested totals, and payout completion register.',
    icon: ClipboardList,
    tag: 'Student aid',
    stat: (d) => (d ? plural(d.applications, 'application') : null),
  },
  {
    type: 'inventory',
    title: 'Inventory & stock balances',
    description: 'Batch-level stock register across store locations with available, reserved, issued units, and expiry dates.',
    icon: Boxes,
    tag: 'Stock control',
    stat: (d) => (d ? plural(d.availableInventoryUnits, 'unit') : null),
  },
];

export function AdminDashboardPage() {
  const [state, setState] = useState<AdminDashboardState>({
    loading: true,
    refreshing: false,
    overview: null,
    error: null,
  });
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [decisionFilter, setDecisionFilter] = useState<'ALL' | 'REVIEWED' | 'PENDING' | 'REJECTED'>('ALL');

  const committeeDecisions = state.overview?.committeeDecisions ?? [];

  const decisionCounts = useMemo(() => {
    let reviewed = 0;
    let pending = 0;
    let rejected = 0;
    for (const item of committeeDecisions) {
      if (item.status === 'REJECTED' || item.status === 'DECLINED') {
        rejected += 1;
        reviewed += 1;
      } else if (item.status === 'SUBMITTED' || item.status === 'MANUAL_REVIEW') {
        pending += 1;
      } else {
        reviewed += 1;
      }
    }
    return { total: committeeDecisions.length, reviewed, pending, rejected };
  }, [committeeDecisions]);

  const visibleDecisions = useMemo(() => {
    if (decisionFilter === 'ALL') return committeeDecisions;
    if (decisionFilter === 'PENDING') {
      return committeeDecisions.filter((item) => item.status === 'SUBMITTED' || item.status === 'MANUAL_REVIEW');
    }
    if (decisionFilter === 'REJECTED') {
      return committeeDecisions.filter((item) => item.status === 'REJECTED' || item.status === 'DECLINED');
    }
    return committeeDecisions.filter(
      (item) => item.status !== 'SUBMITTED' && item.status !== 'MANUAL_REVIEW'
    );
  }, [committeeDecisions, decisionFilter]);

  const formatShortDate = (iso?: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-KE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  };

  useEffect(() => {
    let active = true;
    adminApi
      .overview()
      .then(({ overview }) => {
        if (!active) return;
        setState({
          loading: false,
          refreshing: false,
          overview: overview as AdminOverview,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState((prev) => ({
          loading: false,
          refreshing: false,
          overview: prev.overview,
          error: getErrorMessage(error, 'Failed to load operational overview.'),
        }));
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRefresh = useCallback(() => {
    setState((prev) => ({
      ...prev,
      refreshing: true,
      error: null,
    }));

    adminApi
      .overview()
      .then(({ overview }) =>
        setState({
          loading: false,
          refreshing: false,
          overview: overview as AdminOverview,
          error: null,
        })
      )
      .catch((error: unknown) =>
        setState((prev) => ({
          loading: false,
          refreshing: false,
          overview: prev.overview,
          error: getErrorMessage(error, 'Failed to load operational overview.'),
        }))
      );
  }, []);

  const handleDownloadReport = useCallback(
    async (reportType: AdminReportType, format: AdminReportFormat) => {
      const key = `${reportType}:${format}`;
      setDownloadingKey(key);
      setDownloadError(null);
      setDownloadMessage(null);
      try {
        const filename = await adminApi.downloadReport(reportType, format);
        setDownloadMessage(`Downloaded ${filename}.`);
      } catch (error: unknown) {
        setDownloadError(getErrorMessage(error, 'Failed to download report.'));
      } finally {
        setDownloadingKey(null);
      }
    },
    []
  );

  const data = state.overview;

  return (
    <main className="portal-page admin-page access-workspace overview-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Super administration</p>
          <h1>System overview</h1>
          <p className="cc-policy-lead">
            Monitor CharityChain&apos;s financial, student-support, inventory, and governance activity from one accountable control point.
          </p>
        </div>

        <div className="cc-alerts-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void handleDownloadReport('overview', 'pdf')}
            disabled={downloadingKey !== null}
          >
            <Download size={15} strokeWidth={2} aria-hidden="true" />
            <span>{downloadingKey === 'overview:pdf' ? 'Downloading…' : 'Download report'}</span>
          </button>

          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={handleRefresh}
            disabled={state.loading || state.refreshing}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{state.refreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          <Link className="cc-btn cc-btn--primary cc-btn--sm" to="/admin/users">
            <Users size={15} strokeWidth={2} aria-hidden="true" />
            <span>Manage access</span>
          </Link>
        </div>
      </header>

      {state.error && (
        <div role="alert" className="cc-notice cc-notice--danger cc-access-banner">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <p>{state.error}</p>
        </div>
      )}

      {state.loading ? (
        <section className="cc-policy-card">
          <p className="cc-registry-muted">Loading the operational overview…</p>
        </section>
      ) : (
        <>
          <section className="cc-overview-kpis" aria-label="System impact summary">
            <article className="cc-policy-stat cc-policy-stat--primary">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Confirmed contributions</span>
                <Coins size={16} strokeWidth={1.9} aria-hidden="true" />
              </div>
              <strong className="cc-policy-stat__value">
                KES {fmtCount(data?.confirmedMoneyValue)}
              </strong>
              <p className="cc-policy-stat__sub">
                {plural(data?.confirmedMoneyDonations, 'confirmed money donation')}
              </p>
            </article>

            <article className="cc-policy-stat">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Students supported</span>
                <HeartHandshake size={16} strokeWidth={1.9} aria-hidden="true" />
              </div>
              <strong className="cc-policy-stat__value">{fmtCount(data?.disbursements)}</strong>
              <p className="cc-policy-stat__sub">
                {plural(data?.applications, 'application')}
                {data?.malkiaCases !== undefined
                  ? ` · ${plural(data.malkiaCases, 'Web3 case')}`
                  : ''}
              </p>
            </article>

            <article className="cc-policy-stat">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Available goods</span>
                <Package size={16} strokeWidth={1.9} aria-hidden="true" />
              </div>
              <strong className="cc-policy-stat__value">
                {fmtCount(data?.availableInventoryUnits)}
              </strong>
              <p className="cc-policy-stat__sub">
                {plural(data?.goodsCollections, 'completed goods collection')}
              </p>
            </article>

            <article
              className={`cc-policy-stat${data?.openAnomalies ? ' cc-overview-stat--attention' : ''}`}
            >
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Requires attention</span>
                {data?.openAnomalies ? (
                  <ShieldAlert size={16} strokeWidth={1.9} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={16} strokeWidth={1.9} aria-hidden="true" />
                )}
              </div>
              <strong className="cc-policy-stat__value">{fmtCount(data?.openAnomalies)}</strong>
              <p className="cc-policy-stat__sub">
                {plural(data?.auditEvents, 'retained audit event')}
              </p>
            </article>
          </section>

          <section className="cc-overview-snapshot" aria-label="Current operational snapshot">
            <article className="cc-overview-snap-card">
              <div className="cc-overview-snap-card__head">
                <span>Active students</span>
                <strong>{fmtCount(data?.activeStudents)}</strong>
              </div>
              <p>Verified records available for consistent support assessment.</p>
            </article>

            <article className="cc-overview-snap-card">
              <div className="cc-overview-snap-card__head">
                <span>Verified physical donations</span>
                <strong>{fmtCount(data?.verifiedPhysicalDonations)}</strong>
              </div>
              <p>Confirmed handovers eligible for inventory reconciliation.</p>
            </article>

            <article className="cc-overview-snap-card">
              <div className="cc-overview-snap-card__head">
                <span>Registered accounts</span>
                <strong>{fmtCount(data?.users)}</strong>
              </div>
              <p>
                Accounts controlled through permissions, status, and audit history.
                {data?.pendingBankDeposits ? ` ${plural(data.pendingBankDeposits, 'bank deposit')} awaiting verification.` : ''}
              </p>
            </article>
          </section>
        </>
      )}

      <section className="cc-admin-decisions" aria-labelledby="admin-decisions-title">
        <div className="cc-overview-reports__head">
          <div>
            <p className="section-kicker">Committee oversight</p>
            <h2 id="admin-decisions-title">Committee decisions &amp; influencing criteria</h2>
            <p className="cc-policy-lead">
              Live record of actions taken on student applications, the decision notes recorded by committee reviewers, and the eligibility criteria checked to guide each decision.
            </p>
          </div>
          <div className="cc-admin-decisions__links">
            <Link to="/admin/policies" className="cc-btn cc-btn--secondary cc-btn--sm">
              <SlidersHorizontal size={14} strokeWidth={2} aria-hidden="true" />
              <span>Manage criteria</span>
            </Link>
            <Link to="/admin/activity" className="cc-btn cc-btn--secondary cc-btn--sm">
              <ClipboardList size={14} strokeWidth={2} aria-hidden="true" />
              <span>Activity &amp; flows</span>
            </Link>
          </div>
        </div>

        {committeeDecisions.length > 0 && (
          <div className="cc-admin-decisions__filters" role="group" aria-label="Filter committee decisions">
            {(
              [
                ['ALL', `All (${decisionCounts.total})`],
                ['REVIEWED', `Actioned (${decisionCounts.reviewed})`],
                ['PENDING', `Awaiting review (${decisionCounts.pending})`],
                ['REJECTED', `Rejected / Declined (${decisionCounts.rejected})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`cc-admin-filter-pill${decisionFilter === key ? ' is-active' : ''}`}
                aria-pressed={decisionFilter === key}
                onClick={() => setDecisionFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {visibleDecisions.length === 0 ? (
          <div className="cc-admin-decisions__empty">
            <p>
              {committeeDecisions.length === 0
                ? 'No student assistance reviews have been recorded yet. Once students apply and the committee checks criteria and records decisions, they will appear here.'
                : 'No applications match the selected filter.'}
            </p>
          </div>
        ) : (
          <div className="cc-admin-decisions__list">
            {visibleDecisions.map((item) => {
              const checkedCriteria = item.criteriaEvaluated.filter((c) => c.checked);
              const uncheckedCriteria = item.criteriaEvaluated.filter((c) => !c.checked);
              const statusSlug = item.status.toLowerCase();
              return (
                <article key={item.applicationId} className="cc-admin-decision-card">
                  <header className="cc-admin-decision-card__head">
                    <div className="cc-admin-decision-card__identity">
                      <div className="cc-admin-decision-card__title-row">
                        <h3>{item.student.fullName}</h3>
                        <span className="cc-admin-decision-card__reg">{item.student.registrationNumber}</span>
                        <span className={`cc-decision-status cc-decision-status--${statusSlug}`}>
                          {item.status.replaceAll('_', ' ')}
                        </span>
                        {item.quorum && (
                          <span className="cc-admin-quorum-tally">
                            {item.quorum.approvals}/{item.quorum.threshold} Approved · {item.quorum.declines}/{item.quorum.threshold} Rejected
                          </span>
                        )}
                      </div>
                      <p className="cc-admin-decision-card__meta">
                        <span>{item.reference}</span>
                        <span>·</span>
                        <span>{formatSupportType(item.type)} · {formatApplicationRequest(item)}</span>
                        <span>·</span>
                        <span>{item.semesterCode}</span>
                        <span>·</span>
                        <span>{formatShortDate(item.decidedAt)}</span>
                      </p>
                    </div>
                    <Link
                      to={`/committee/review/${item.applicationId}`}
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                    >
                      <span>Inspect case</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  </header>

                  <div className="cc-admin-decision-card__body">
                    <div className="cc-admin-decision-block">
                      <span className="cc-admin-decision-block__label">
                        Action taken &amp; decision rationale
                        {item.decidedBy ? ` · ${item.decidedBy}` : ''}
                      </span>
                      <p className="cc-admin-decision-block__note">
                        {item.decisionNote
                          ? item.decisionNote
                          : item.status === 'SUBMITTED' || item.status === 'MANUAL_REVIEW'
                            ? 'Submitted by student — awaiting committee review note.'
                            : `Status updated to ${item.status.replaceAll('_', ' ')}.`}
                      </p>
                      {item.approvalRound && item.approvalRound.decisions.length > 0 && (
                        <ul className="cc-admin-decision-signers">
                          {item.approvalRound.decisions.map((sig, idx) => (
                            <li key={sig.id}>
                              <strong>
                                {sig.signerName ?? `Committee member ${idx + 1}`} ({sig.decision})
                              </strong>
                              : {sig.rationale}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="cc-admin-decision-block">
                      <span className="cc-admin-decision-block__label">
                        Influencing criteria checked ({item.checkedCount} of {item.totalCriteria})
                      </span>
                      {checkedCriteria.length === 0 ? (
                        <p className="cc-admin-decision-block__muted">
                          No checklist criteria marked yet for this application.
                        </p>
                      ) : (
                        <ul className="cc-admin-criteria-pills">
                          {checkedCriteria.map((crit) => (
                            <li key={crit.criterionId} className="cc-admin-criterion-pill is-checked">
                              <Check size={13} strokeWidth={2.5} aria-hidden="true" />
                              <span>
                                <strong>{crit.title}</strong>
                                {crit.notes ? ` — ${crit.notes}` : ''}
                              </span>
                            </li>
                          ))}
                          {uncheckedCriteria.map((crit) => (
                            <li key={crit.criterionId} className="cc-admin-criterion-pill">
                              <span>{crit.title} (unchecked)</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>

                  {item.seats && item.seats.length > 0 && (
                    <div className="cc-admin-seats-block">
                      <span className="cc-admin-decision-block__label">
                        3-Member committee votes (2-of-3 quorum)
                      </span>
                      <div className="cc-admin-seats-grid">
                        {item.seats.map((seat, index) => {
                          const seatChecked = seat.criteriaEvaluated.filter((c) => c.checked);
                          const seatTone =
                            seat.status === 'APPROVE'
                              ? 'is-approved'
                              : seat.status === 'DECLINE'
                                ? 'is-declined'
                                : 'is-pending';
                          return (
                            <div key={seat.seat} className={`cc-admin-seat-card ${seatTone}`}>
                              <div className="cc-admin-seat-card__top">
                                <div>
                                  <span className="cc-admin-seat-card__role">Committee member {index + 1}</span>
                                  <strong>{seat.memberName ?? (seat.assigned ? 'Assigned' : 'Open seat')}</strong>
                                </div>
                                <span className={`cc-admin-seat-badge ${seatTone}`}>
                                  {seat.status === 'APPROVE'
                                    ? 'Approved'
                                    : seat.status === 'DECLINE'
                                      ? 'Rejected'
                                      : 'Pending'}
                                </span>
                              </div>
                              {seat.rationale && (
                                <p className="cc-admin-seat-card__note">&ldquo;{seat.rationale}&rdquo;</p>
                              )}
                              {seatChecked.length > 0 && (
                                <ul className="cc-admin-seat-card__criteria">
                                  {seatChecked.map((c) => (
                                    <li key={c.criterionId}>
                                      <Check size={11} strokeWidth={2.5} aria-hidden="true" />
                                      <span>{c.title}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="cc-admin-decisions" aria-labelledby="admin-rejected-declarations-title">
        <div className="cc-admin-decisions__head">
          <div>
            <p className="section-kicker">Clerk desk escalations</p>
            <h2 id="admin-rejected-declarations-title">
              Rejected donor drop-off declarations ({fmtCount(data?.rejectedDeclarationsCount ?? data?.rejectedDeclarations?.length ?? 0)})
            </h2>
            <p className="cc-policy-lead">
              When physical goods or counts brought to the desk do not match what a donor declared in their portal, clerks reject the declaration with a reason and escalate it here for oversight.
            </p>
          </div>
          <Link to="/admin/activity" className="cc-btn cc-btn--secondary cc-btn--sm">
            <span>Open activity ledger</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>

        {(data?.rejectedDeclarations?.length ?? 0) === 0 ? (
          <div className="cc-admin-decisions__empty">
            <p>No donor drop-off declarations have been rejected by clerks.</p>
          </div>
        ) : (
          <div className="cc-admin-decisions__list">
            {(data?.rejectedDeclarations ?? []).map((item) => (
              <article key={item.id} className="cc-admin-decision-card">
                <header className="cc-admin-decision-card__head">
                  <div className="cc-admin-decision-card__identity">
                    <div className="cc-admin-decision-card__title-row">
                      <h3>{item.donorName}</h3>
                      <span className="cc-admin-decision-card__reg">{item.referenceCode}</span>
                      <span className="cc-decision-status cc-decision-status--rejected">
                        REJECTED BY CLERK
                      </span>
                    </div>
                    <p className="cc-admin-decision-card__meta">
                      <span>Phone: {item.donorPhone}</span>
                      {item.donorEmail && (
                        <>
                          <span>·</span>
                          <span>{item.donorEmail}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>Kind: {item.kind}</span>
                      <span>·</span>
                      <span>
                        Rejected by: {item.rejectedBy?.name ?? item.rejectedBy?.email ?? 'Clerk'}
                      </span>
                      <span>·</span>
                      <span>{new Date(item.rejectedAt).toLocaleString('en-KE')}</span>
                    </p>
                  </div>
                </header>

                <div className="cc-admin-decision-card__body">
                  <div className="cc-admin-decision-block">
                    <span className="cc-admin-decision-block__label">
                      Clerk mismatch / rejection reason
                    </span>
                    <p className="cc-admin-decision-block__note">&ldquo;{item.rejectionReason}&rdquo;</p>
                  </div>

                  <div className="cc-admin-decision-block">
                    <span className="cc-admin-decision-block__label">
                      Items originally declared by donor ({item.lines.length})
                    </span>
                    <ul className="cc-admin-decision-signers">
                      {item.lines.map((line, idx) => (
                        <li key={`${item.id}-line-${idx}`}>
                          <strong>{line.itemName}</strong>:{' '}
                          {line.lineType === 'CASH'
                            ? `KES ${Number(line.declaredValue ?? 0).toLocaleString()}`
                            : `${Number(line.quantity).toLocaleString()} ${line.unit}`}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="cc-overview-reports" aria-labelledby="admin-reports-title">
        <div className="cc-overview-reports__head">
          <div>
            <p className="section-kicker">Reports &amp; exports</p>
            <h2 id="admin-reports-title">Download operational reports</h2>
            <p className="cc-policy-lead">
              Export live, server-generated PDF summaries or CSV spreadsheets for governance meetings and audits.
            </p>
          </div>
          <Link to="/app/reports" className="cc-btn cc-btn--secondary cc-btn--sm">
            <FileText size={15} strokeWidth={2} aria-hidden="true" />
            <span>Quarterly audit reports</span>
          </Link>
        </div>

        {downloadMessage && (
          <div role="status" className="cc-notice cc-notice--success cc-access-banner">
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
            <p>{downloadMessage}</p>
          </div>
        )}
        {downloadError && (
          <div role="alert" className="cc-notice cc-notice--danger cc-access-banner">
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
            <p>{downloadError}</p>
          </div>
        )}

        <div className="cc-reports-export-grid">
          {ADMIN_REPORTS.map((report) => {
            const ReportIcon = report.icon;
            const statLabel = report.stat?.(data) ?? null;
            const pdfBusy = downloadingKey === `${report.type}:pdf`;
            const csvBusy = downloadingKey === `${report.type}:csv`;
            return (
              <article key={report.type} className="cc-report-export-card">
                <div className="cc-report-export-card__body">
                  <header className="cc-report-export-card__head">
                    <span className="cc-inv-card__icon" aria-hidden="true">
                      <ReportIcon size={18} strokeWidth={1.9} />
                    </span>
                    <div className="cc-report-export-card__tags">
                      <span className="cc-report-tag">{report.tag}</span>
                      {statLabel && <span className="cc-cases-cat">{statLabel}</span>}
                    </div>
                  </header>
                  <h3>{report.title}</h3>
                  <p>{report.description}</p>
                </div>
                <div className="cc-report-export-card__footer">
                  <span className="cc-report-export-card__meta">Live PDF &amp; CSV</span>
                  <div className="cc-report-export-card__actions">
                    <button
                      type="button"
                      className="cc-btn cc-btn--primary cc-btn--sm"
                      disabled={downloadingKey !== null}
                      onClick={() => void handleDownloadReport(report.type, 'pdf')}
                    >
                      <FileText size={14} strokeWidth={2} aria-hidden="true" />
                      <span>{pdfBusy ? 'Generating…' : 'Download PDF'}</span>
                    </button>
                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                      disabled={downloadingKey !== null}
                      onClick={() => void handleDownloadReport(report.type, 'csv')}
                    >
                      <FileSpreadsheet size={14} strokeWidth={2} aria-hidden="true" />
                      <span>{csvBusy ? 'Generating…' : 'Download CSV'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="cc-overview-areas" aria-labelledby="admin-areas-title">
        <div className="cc-overview-areas__intro">
          <p className="section-kicker">Administration</p>
          <h2 id="admin-areas-title">Manage each operational area</h2>
          <p className="cc-policy-lead">
            Open the focused workspace for the records and controls you need to manage.
          </p>
        </div>

        <div className="cc-overview-grid">
          {WORKSPACES.map((item) => {
            const Icon = item.icon;
            const badgeText = item.badge?.(data) ?? null;
            return (
              <Link to={item.to} key={item.to} className="cc-admin-card-link">
                <article className="cc-admin-card">
                  <header className="cc-admin-card__head">
                    <span className="cc-inv-card__icon" aria-hidden="true">
                      <Icon size={18} strokeWidth={1.9} />
                    </span>
                    {badgeText && <span className="cc-cases-cat">{badgeText}</span>}
                  </header>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                  <span className="cc-admin-card__cta">
                    <span>Open workspace</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </span>
                </article>
              </Link>
            );
          })}
        </div>
      </section>

      <aside className="cc-overview-boundary" aria-label="Governance boundary">
        <Shield size={18} strokeWidth={1.9} aria-hidden="true" />
        <div>
          <strong>Governance boundary</strong>
          <p>
            Administration controls access and configuration; it cannot replace committee approval, confirm unsupported money, release unconfirmed goods, alter provider evidence, or erase audit history.
          </p>
        </div>
      </aside>
    </main>
  );
}
