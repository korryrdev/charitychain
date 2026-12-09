import { Link } from 'react-router-dom';
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  GraduationCap,
  MessageSquareWarning,
  Package,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { studentRecordsApi } from '../../features/studentVetting/services/vetting.api';
import { applicationsApi } from '../../features/assistanceApplications/services/applications.api';
import {
  formatApplicationRequest,
  formatSupportType,
  type RequestedGoodsItem,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { getErrorMessage } from '../../services/errorMapper';

interface SemesterSummary {
  code: string;
  name: string;
  academicYear?: string;
  feeDueAt?: string | null;
  active?: boolean;
}

interface FinancialRecordItem {
  semester: SemesterSummary;
  invoicedAmount: string | number;
  paidAmount: string | number;
  aidAmount: string | number;
  outstandingBalance: string | number;
  currency?: string;
  status: string;
}

interface FinanceBlockItem {
  id: string;
  semesterCode: string;
  blockType: string;
  reason: string;
  blockedAt: string;
  resolvedAt?: string | null;
}

interface AidRecordItem {
  id: string;
  providerName: string;
  aidType: string;
  disbursedAmount: string | number;
  status: string;
}

interface UniversityRecordPayload {
  record: {
    student: {
      id: string;
      registrationNumber: string;
      fullName: string;
      programme: string;
      school: string;
      yearOfStudy: number;
      academicStatus: string;
    };
    activeSemester?: SemesterSummary | null;
    financialRecords?: FinancialRecordItem[];
    aidRecords?: AidRecordItem[];
    financeBlocks?: FinanceBlockItem[];
  };
}

interface ApplicationHistoryEntry {
  fromStatus?: string | null;
  toStatus: string;
  reason: string;
  version: number;
  createdAt: string;
}

interface StudentCommitteeSeat {
  seat: 'CHAIRPERSON' | 'TREASURER' | 'SECRETARY';
  seatLabel: string;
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

interface StudentApplicationQuorum {
  threshold: number;
  totalSeats: number;
  approvals: number;
  declines: number;
  pendingVotes: number;
  outcome: 'APPROVED' | 'DECLINED' | 'OPEN';
  seats: StudentCommitteeSeat[];
  checkedCriteria?: Array<{
    criterionId: string;
    title: string;
    category: string;
    notes?: string | null;
  }>;
}

interface StudentApplicationItem {
  id: string;
  reference: string;
  type: 'TUITION' | 'UPKEEP' | 'GOODS' | string;
  requestedAmount: string | number;
  requestedItems?: RequestedGoodsItem[];
  status: string;
  semester?: SemesterSummary | null;
  submittedAt?: string | null;
  updatedAt?: string | null;
  history?: ApplicationHistoryEntry[];
  committeeQuorum?: StudentApplicationQuorum | null;
}

interface ApplicationsMineResponse {
  items?: StudentApplicationItem[];
}

const ACTIVE_APPLICATION_STATUSES = new Set([
  'SUBMITTED',
  'VETTING',
  'MANUAL_REVIEW',
  'VERIFIED',
  'AWAITING_APPROVALS',
  'APPROVED',
  'DISBURSEMENT_PENDING',
]);

const formatKes = (amount: unknown): string => {
  const numeric = Number(amount ?? 0);
  if (!Number.isFinite(numeric)) return 'KES 0';
  return `KES ${numeric.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
};

const formatDate = (value?: string | null): string =>
  value
    ? new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium' }).format(new Date(value))
    : '—';

function statusTone(status: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case 'VERIFIED':
    case 'APPROVED':
    case 'FUNDED':
    case 'ACTIVE':
    case 'CONFIRMED':
    case 'RELEASED':
      return 'success';
    case 'MANUAL_REVIEW':
    case 'DISBURSEMENT_PENDING':
    case 'PENDING_CONFIRMATION':
      return 'warning';
    case 'REJECTED':
    case 'DECLINED':
    case 'SUSPENDED':
    case 'BLOCKED':
      return 'danger';
    case 'SUBMITTED':
    case 'VETTING':
    case 'AWAITING_APPROVALS':
      return 'info';
    default:
      return 'neutral';
  }
}

const formatDateTime = (value?: string | null): string =>
  value
    ? new Intl.DateTimeFormat('en-KE', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(value))
    : '';

export function StudentDashboardPage() {
  const queryClient = useQueryClient();

  const applicationsQuery = useQuery<ApplicationsMineResponse>({
    queryKey: ['student-applications'],
    queryFn: async () => (await applicationsApi.mine({ pageSize: 6 })) as ApplicationsMineResponse,
    refetchOnWindowFocus: true,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return items.some((app) => ACTIVE_APPLICATION_STATUSES.has(app.status)) ? 10_000 : 30_000;
    },
    staleTime: 10_000,
  });

  const applications = useMemo(
    () => applicationsQuery.data?.items ?? [],
    [applicationsQuery.data]
  );

  const hasActiveApplications = useMemo(
    () => applications.some((app) => ACTIVE_APPLICATION_STATUSES.has(app.status)),
    [applications]
  );

  const recordQuery = useQuery<UniversityRecordPayload>({
    queryKey: ['student-university-record'],
    queryFn: async () => (await studentRecordsApi.mine()) as UniversityRecordPayload,
    refetchOnWindowFocus: true,
    refetchInterval: hasActiveApplications ? 10_000 : 30_000,
    staleTime: 10_000,
  });

  const record = recordQuery.data?.record ?? null;
  const student = record?.student ?? null;

  const activeFinancial = useMemo(() => {
    const list = record?.financialRecords ?? [];
    return list.find((entry) => entry.semester?.active) ?? list[0] ?? null;
  }, [record]);

  const activeSemester = activeFinancial?.semester ?? record?.activeSemester ?? null;

  const activeFinanceBlocks = useMemo(
    () => (record?.financeBlocks ?? []).filter((block) => !block.resolvedAt),
    [record]
  );

  const semesterApplications = useMemo(() => {
    if (!activeSemester?.code) return applications;
    return applications.filter((app) => app.semester?.code === activeSemester.code);
  }, [applications, activeSemester]);

  const tuitionApplication = useMemo(
    () => semesterApplications.find((app) => app.type === 'TUITION') ?? null,
    [semesterApplications]
  );

  const upkeepApplication = useMemo(
    () => semesterApplications.find((app) => app.type === 'UPKEEP') ?? null,
    [semesterApplications]
  );

  const goodsApplication = useMemo(
    () => semesterApplications.find((app) => app.type === 'GOODS') ?? null,
    [semesterApplications]
  );

  const isRefreshing =
    recordQuery.isFetching ||
    applicationsQuery.isFetching;

  const loadError =
    recordQuery.isError && applicationsQuery.isError
      ? getErrorMessage(recordQuery.error, 'Unable to load student dashboard.')
      : recordQuery.isError
        ? getErrorMessage(recordQuery.error, 'Unable to load your university record.')
        : applicationsQuery.isError
          ? getErrorMessage(applicationsQuery.error, 'Unable to load your applications.')
          : null;

  const handleRefresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['student-university-record'] }),
      queryClient.invalidateQueries({ queryKey: ['student-applications'] }),
    ]);
  };

  return (
    <main className="portal-page student-page access-workspace student-workspace">
      <header className="cc-access-header cc-student-header">
        <div>
          <p className="section-kicker">Student support</p>
          <h1>Support decisions grounded in your verified record.</h1>
          <p className="cc-student-lead">
            Your university record is read-only. The 3-member committee reviews your verified record independently under a 2-of-3 quorum without manual fee-statement uploads.
          </p>
        </div>

        <div className="cc-student-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
          >
            <RefreshCw size={16} strokeWidth={2} aria-hidden="true" />
            <span>{isRefreshing ? 'Syncing…' : 'Refresh'}</span>
          </button>

          <Link to="/student/record" className="cc-btn cc-btn--secondary">
            <BookOpen size={16} strokeWidth={2} aria-hidden="true" />
            <span>University record</span>
          </Link>

          <Link to="/student/apply" className="cc-btn cc-btn--primary">
            <PlusCircle size={16} strokeWidth={2} aria-hidden="true" />
            <span>Request assistance</span>
          </Link>
        </div>
      </header>

      {loadError && (
        <div role="alert" className="cc-notice cc-notice--danger cc-access-banner">
          <AlertTriangle size={20} strokeWidth={2} aria-hidden="true" />
          <p>{loadError}</p>
        </div>
      )}

      {activeFinanceBlocks.length > 0 && (
        <div role="status" className="cc-notice cc-notice--warning cc-student-alert">
          <ShieldAlert size={20} strokeWidth={2} aria-hidden="true" />
          <div className="cc-student-alert__body">
            <strong>
              {activeFinanceBlocks.length} active finance hold
              {activeFinanceBlocks.length === 1 ? '' : 's'} on your record
            </strong>
            <p>
              {activeFinanceBlocks[0].reason} ({activeFinanceBlocks[0].blockType.replaceAll('_', ' ')}). Review your statement or request a discrepancy check.
            </p>
          </div>
          <Link to="/student/appeals" className="cc-btn cc-btn--secondary cc-btn--sm">
            Request review
          </Link>
        </div>
      )}

      {recordQuery.isLoading && !record && (
        <section className="cc-policy-skeleton" aria-live="polite">
          Loading your verified university record and recent assistance requests…
        </section>
      )}

      {student && (
        <>
          <section className="cc-student-summary" aria-label="Verified student overview">
            <article className="cc-policy-stat cc-policy-stat--primary cc-student-stat">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Registration number</span>
                <GraduationCap size={18} strokeWidth={1.9} aria-hidden="true" />
              </div>
              <strong className="cc-policy-stat__value">{student.registrationNumber}</strong>
              <p className="cc-policy-stat__sub">
                {student.programme} · Year {student.yearOfStudy}
              </p>
              <p className="cc-student-stat__meta">{student.school}</p>
            </article>

            <article className="cc-policy-stat cc-student-stat">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Current fee balance</span>
                <Wallet size={18} strokeWidth={1.9} aria-hidden="true" />
              </div>
              {activeFinancial ? (
                <>
                  <strong className="cc-policy-stat__value">
                    {formatKes(activeFinancial.outstandingBalance)}
                  </strong>
                  <p className="cc-policy-stat__sub">
                    {activeFinancial.semester.name}
                    {activeFinancial.semester.academicYear
                      ? ` (${activeFinancial.semester.academicYear})`
                      : ''}
                    {' · '}
                    {activeFinancial.status.replaceAll('_', ' ')}
                  </p>
                  <p className="cc-student-stat__meta">
                    Invoiced {formatKes(activeFinancial.invoicedAmount)} · Paid{' '}
                    {formatKes(activeFinancial.paidAmount)}
                  </p>
                </>
              ) : (
                <>
                  <strong className="cc-policy-stat__value cc-student-stat__value--pending">
                    Fee statement pending sync
                  </strong>
                  <p className="cc-policy-stat__sub">
                    {activeSemester
                      ? `Active term: ${activeSemester.name}${activeSemester.academicYear ? ` (${activeSemester.academicYear})` : ''}`
                      : 'No active semester record configured'}
                  </p>
                  <p className="cc-student-stat__meta">
                    Tuition requests up to KES 150,000 route directly to manual committee review.
                  </p>
                </>
              )}
            </article>

            <article className="cc-policy-stat cc-student-stat">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Academic status</span>
                <ShieldCheck size={18} strokeWidth={1.9} aria-hidden="true" />
              </div>
              <div className="cc-student-status-row">
                <strong className="cc-policy-stat__value">
                  {student.academicStatus.replaceAll('_', ' ')}
                </strong>
                <span
                  className={`cc-student-status cc-student-status--${statusTone(
                    student.academicStatus
                  )}`}
                >
                  Verified record
                </span>
              </div>
              <p className="cc-policy-stat__sub">
                {(record?.aidRecords?.length ?? 0) > 0
                  ? `${record?.aidRecords?.length} institutional aid record${record?.aidRecords?.length === 1 ? '' : 's'} linked`
                  : 'No external scholarship or HELB record linked'}
              </p>
              <p className="cc-student-stat__meta">
                {activeFinanceBlocks.length > 0
                  ? `${activeFinanceBlocks.length} unresolved finance hold${activeFinanceBlocks.length === 1 ? '' : 's'}`
                  : 'No active finance blocks'}
              </p>
            </article>
          </section>

          <div className="cc-student-workspace-grid">
            <section className="cc-policy-card cc-student-card" aria-labelledby="semester-support-heading">
              <div className="cc-policy-card__head">
                <div>
                  <p className="section-kicker">Active semester pathways</p>
                  <h2 id="semester-support-heading">Assistance allowances &amp; limits</h2>
                  <p className="cc-student-card__sub">
                    You may maintain one active Tuition, one Upkeep, and one Physical goods request per semester.
                  </p>
                </div>
                {activeSemester && (
                  <span className="cc-semester-pill">
                    <Calendar size={15} aria-hidden="true" />
                    <span>
                      {activeSemester.name}
                      {activeSemester.academicYear ? ` · ${activeSemester.academicYear}` : ''}
                    </span>
                  </span>
                )}
              </div>

              <div className="cc-student-pathways">
                <div className="cc-student-pathway">
                  <div>
                    <div className="cc-student-pathway__head">
                      <strong>Tuition fee support</strong>
                      {tuitionApplication ? (
                        <span
                          className={`cc-student-status cc-student-status--${statusTone(
                            tuitionApplication.status
                          )}`}
                        >
                          {tuitionApplication.status.replaceAll('_', ' ')}
                        </span>
                      ) : (
                        <span className="cc-student-status cc-student-status--success">
                          Available
                        </span>
                      )}
                    </div>
                    <p>
                      {activeFinancial
                        ? `Up to your verified fee balance of ${formatKes(activeFinancial.outstandingBalance)}.`
                        : 'Up to KES 150,000 while awaiting institutional fee statement sync.'}
                    </p>
                  </div>
                  {tuitionApplication ? (
                    <Link
                      to={`/student/applications/${tuitionApplication.id}`}
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                    >
                      <span>Track {tuitionApplication.reference}</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  ) : (
                    <Link to="/student/apply?type=TUITION" className="cc-btn cc-btn--primary cc-btn--sm">
                      <span>Apply for tuition</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  )}
                </div>

                <div className="cc-student-pathway">
                  <div>
                    <div className="cc-student-pathway__head">
                      <strong>Student upkeep support</strong>
                      {upkeepApplication ? (
                        <span
                          className={`cc-student-status cc-student-status--${statusTone(
                            upkeepApplication.status
                          )}`}
                        >
                          {upkeepApplication.status.replaceAll('_', ' ')}
                        </span>
                      ) : (
                        <span className="cc-student-status cc-student-status--success">
                          Available
                        </span>
                      )}
                    </div>
                    <p>Short-term living and academic essentials assistance up to KES 15,000 per term.</p>
                  </div>
                  {upkeepApplication ? (
                    <Link
                      to={`/student/applications/${upkeepApplication.id}`}
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                    >
                      <span>Track {upkeepApplication.reference}</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  ) : (
                    <Link to="/student/apply?type=UPKEEP" className="cc-btn cc-btn--secondary cc-btn--sm">
                      <span>Apply for upkeep</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  )}
                </div>

                <div className="cc-student-pathway">
                  <div>
                    <div className="cc-student-pathway__head">
                      <strong>Physical goods support</strong>
                      {goodsApplication ? (
                        <span
                          className={`cc-student-status cc-student-status--${statusTone(
                            goodsApplication.status
                          )}`}
                        >
                          {goodsApplication.status.replaceAll('_', ' ')}
                        </span>
                      ) : (
                        <span className="cc-student-status cc-student-status--success">
                          Available
                        </span>
                      )}
                    </div>
                    <p>
                      {goodsApplication
                        ? `Requested: ${formatApplicationRequest(goodsApplication)}.`
                        : 'Essential physical goods from the configured store catalog reviewed by the committee.'}
                    </p>
                  </div>
                  {goodsApplication ? (
                    <Link
                      to={`/student/applications/${goodsApplication.id}`}
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                    >
                      <span>Track {goodsApplication.reference}</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  ) : (
                    <Link to="/student/apply?type=GOODS" className="cc-btn cc-btn--secondary cc-btn--sm">
                      <span>Apply for goods</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </div>

              {activeSemester?.feeDueAt && (
                <p className="cc-student-card__footnote">
                  <Calendar size={15} aria-hidden="true" />
                  <span>Semester fee deadline: {formatDate(activeSemester.feeDueAt)}</span>
                </p>
              )}
            </section>

            <section className="cc-policy-card cc-student-card" aria-labelledby="student-guide-heading">
              <div className="cc-policy-card__head">
                <div>
                  <p className="section-kicker">How committee review works</p>
                  <h2 id="student-guide-heading">2-of-3 review &amp; quick links</h2>
                  <p className="cc-student-card__sub">
                    Tuition, upkeep, and in-stock physical goods applications all go through the same independent 3-member committee review.
                  </p>
                </div>
              </div>

              <div className="cc-student-empty-inline">
                <p>
                  Apply once per support type each active semester. Two matching committee member votes approve or decline your request, and every decision and rationale appears directly below on your dashboard.
                </p>
                <Link to="/student/apply?type=GOODS" className="cc-btn cc-btn--secondary cc-btn--sm">
                  <Package size={15} aria-hidden="true" />
                  <span>Request in-stock physical goods</span>
                </Link>
              </div>

              <div className="cc-student-quick-links" aria-label="Student quick links">
                <Link to="/student/record" className="cc-student-quick-link">
                  <FileText size={16} aria-hidden="true" />
                  <span>Full fee &amp; aid record</span>
                </Link>
                <Link to="/student/applications" className="cc-student-quick-link">
                  <ClipboardCheck size={16} aria-hidden="true" />
                  <span>Application timeline</span>
                </Link>
                <Link to="/student/appeals" className="cc-student-quick-link">
                  <MessageSquareWarning size={16} aria-hidden="true" />
                  <span>Discrepancy review</span>
                </Link>
              </div>
            </section>
          </div>

          {applications.some((app) => app.status !== 'DRAFT') && (
            <section
              className="cc-policy-card cc-student-card"
              aria-labelledby="student-committee-decisions-heading"
            >
              <div className="cc-policy-card__head">
                <div>
                  <p className="section-kicker">2-of-3 committee quorum</p>
                  <h2 id="student-committee-decisions-heading">Committee decisions on your requests</h2>
                  <p className="cc-student-card__sub">
                    Every assistance request is independently reviewed by 3 committee seats. Two approvals approve the request; two rejections decline it.
                  </p>
                </div>
                {hasActiveApplications && (
                  <span className="cc-student-live-pill">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>Live updates</span>
                  </span>
                )}
              </div>

              <div className="student-dash-decisions">
                {applications
                  .filter((app) => app.status !== 'DRAFT')
                  .map((app) => {
                    const quorum = app.committeeQuorum;
                    const seats = quorum?.seats ?? [];
                    const checkedCriteria = quorum?.checkedCriteria ?? [];
                    return (
                      <article key={app.id} className="student-dash-decision">
                        <header className="student-dash-decision__head">
                          <div className="student-dash-decision__meta">
                            <div className="student-dash-decision__title-row">
                              <strong>
                                {formatSupportType(app.type, 'support')}
                              </strong>
                              <code>{app.reference}</code>
                              <span
                                className={`cc-student-status cc-student-status--${statusTone(app.status)}`}
                              >
                                {app.status.replaceAll('_', ' ')}
                              </span>
                            </div>
                            <p>
                              {formatApplicationRequest(app)} · {app.semester?.name ?? app.semester?.code ?? 'Active semester'}
                              {quorum
                                ? ` · ${quorum.approvals}/${quorum.threshold} Approved · ${quorum.declines}/${quorum.threshold} Rejected`
                                : ''}
                            </p>
                          </div>
                          <div className="student-dash-decision__actions">
                            <Link
                              to={`/student/applications/${app.id}/vetting`}
                              className="cc-btn cc-btn--secondary cc-btn--sm"
                            >
                              <span>Full assessment</span>
                              <ArrowRight size={14} aria-hidden="true" />
                            </Link>
                          </div>
                        </header>

                        {seats.length > 0 && (
                          <div className="student-quorum-grid">
                            {seats.map((seat, index) => {
                              const tone =
                                seat.status === 'APPROVE'
                                  ? 'is-approved'
                                  : seat.status === 'DECLINE'
                                    ? 'is-declined'
                                    : 'is-pending';
                              const seatChecked = seat.criteriaEvaluated.filter((c) => c.checked);
                              return (
                                <div key={seat.seat} className={`student-quorum-card ${tone}`}>
                                  <div className="student-quorum-card__head">
                                    <strong>Committee member {index + 1}</strong>
                                    <span className={`student-quorum-badge ${tone}`}>
                                      {seat.status === 'APPROVE' ? (
                                        <>
                                          <CheckCircle2 size={12} aria-hidden="true" /> Approved
                                        </>
                                      ) : seat.status === 'DECLINE' ? (
                                        <>
                                          <XCircle size={12} aria-hidden="true" /> Rejected
                                        </>
                                      ) : (
                                        <>
                                          <Clock size={12} aria-hidden="true" /> Pending
                                        </>
                                      )}
                                    </span>
                                  </div>
                                  {seat.status !== 'PENDING' ? (
                                    <div className="student-quorum-card__body">
                                      {seat.rationale && (
                                        <p className="student-quorum-card__note">&ldquo;{seat.rationale}&rdquo;</p>
                                      )}
                                      {seatChecked.length > 0 && (
                                        <ul className="student-quorum-card__criteria">
                                          {seatChecked.map((c) => (
                                            <li key={c.criterionId}>
                                              <Check size={11} strokeWidth={2.5} aria-hidden="true" />
                                              <span>{c.title}</span>
                                            </li>
                                          ))}
                                        </ul>
                                      )}
                                      {seat.signedAt && (
                                        <small className="student-assessment-item__date">
                                          {formatDateTime(seat.signedAt)}
                                        </small>
                                      )}
                                    </div>
                                  ) : (
                                    <p className="student-quorum-card__waiting">
                                      Awaiting independent review.
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {checkedCriteria.length > 0 && seats.every((s) => s.criteriaEvaluated.length === 0) && (
                          <div className="student-dash-decision__criteria">
                            <span>Criteria reviewed:</span>
                            <ul className="student-quorum-card__criteria">
                              {checkedCriteria.map((c) => (
                                <li key={c.criterionId}>
                                  <Check size={11} strokeWidth={2.5} aria-hidden="true" />
                                  <span>{c.title}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </article>
                    );
                  })}
              </div>
            </section>
          )}

          <section className="cc-policy-card cc-student-card" aria-labelledby="student-applications-heading">
            <div className="cc-policy-card__head">
              <div>
                <p className="section-kicker">Recent requests</p>
                <h2 id="student-applications-heading">Your applications</h2>
                <p className="cc-student-card__sub">
                  Track your assistance requests, 2-of-3 committee decisions, and disbursement progress.
                  {hasActiveApplications ? ' Live updates refresh automatically every 10 seconds.' : ''}
                </p>
              </div>

              <div className="cc-student-table-actions">
                {hasActiveApplications && (
                  <span className="cc-student-live-pill">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>Live status sync</span>
                  </span>
                )}
                <Link className="cc-btn cc-btn--secondary" to="/student/applications">
                  View all applications
                </Link>
              </div>
            </div>

            {applicationsQuery.isLoading ? (
              <p className="cc-student-muted">Loading your assistance applications…</p>
            ) : applications.length > 0 ? (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="student-applications-heading"
                className="cc-responsive-table-wrap"
              >
                <table className="cc-responsive-table cc-student-app-table">
                  <caption className="cc-sr-only">Recent student assistance applications</caption>
                  <thead>
                    <tr>
                      <th scope="col">Reference</th>
                      <th scope="col">Support type</th>
                      <th scope="col">Requested</th>
                      <th scope="col">Semester</th>
                      <th scope="col">Committee quorum</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="is-right">
                        Details
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {applications.map((application) => {
                      const q = application.committeeQuorum;
                      return (
                        <tr key={application.id}>
                          <th scope="row">
                            <Link
                              to={`/student/applications/${application.id}`}
                              className="cc-link cc-student-ref-link"
                            >
                              <code>{application.reference}</code>
                            </Link>
                          </th>
                          <td>
                            <span className="cc-cases-cat">
                              {formatSupportType(application.type)}
                            </span>
                          </td>
                          <td className="cc-pharmacy-num">
                            {formatApplicationRequest(application)}
                          </td>
                          <td>{application.semester?.name ?? '—'}</td>
                          <td>
                            {q
                              ? `${q.approvals}/${q.threshold} approved · ${q.declines}/${q.threshold} rejected`
                              : 'Pending'}
                          </td>
                          <td>
                            <span
                              className={`cc-student-status cc-student-status--${statusTone(
                                application.status
                              )}`}
                            >
                              {application.status.replaceAll('_', ' ')}
                            </span>
                          </td>
                          <td className="is-right">
                            <div className="cc-student-row-links">
                              {application.status !== 'DRAFT' && (
                                <Link
                                  to={`/student/applications/${application.id}/vetting`}
                                  className="cc-link"
                                >
                                  Assessment
                                </Link>
                              )}
                              <Link
                                to={`/student/applications/${application.id}`}
                                className="cc-link"
                              >
                                {application.status === 'DRAFT' ? 'Complete draft' : 'Timeline'}
                              </Link>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="cc-cases-empty">
                <span className="cc-empty__icon" aria-hidden="true">
                  <FileText size={24} strokeWidth={1.6} />
                </span>
                <h3>You have not made an assistance request yet</h3>
                <p>
                  Submit a Tuition, Upkeep, or Physical goods assistance request grounded in your verified university record for 2-of-3 committee review.
                </p>
                <Link to="/student/apply" className="cc-btn cc-btn--primary">
                  Request assistance
                </Link>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
