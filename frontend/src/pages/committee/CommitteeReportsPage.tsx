import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FileText,
  HandCoins,
  Package,
  RefreshCw,
  Users,
  Wallet,
} from 'lucide-react';
import {
  approvalsApi,
  type CommitteeReportCategory,
  type CommitteeReportFormat,
  type CommitteeReportType,
} from '../../features/committeeApprovals/services/approvals.api';
import {
  formatApplicationRequest,
  formatSupportType,
  type RequestedGoodsItem,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { getErrorMessage } from '../../services/errorMapper';

interface CommitteeReportMetrics {
  totalApplications: number;
  pendingReview: number;
  awaitingVotes: number;
  approvedCount: number;
  declinedCount: number;
  cashCount: number;
  goodsCount: number;
  approvedCashCount: number;
  approvedGoodsCount: number;
  totalCashCommitted: number;
  totalCashDisbursed: number;
  totalGoodsUnitsApproved: number;
  totalVotesCast: number;
  activeMembersCount: number;
}

interface CommitteeMemberParticipation {
  seat: string;
  slotLabel: string;
  assigned: boolean;
  status: string;
  memberName: string;
  memberEmail: string;
  approvals: number;
  declines: number;
  totalVotes: number;
  approvalRate: number;
  lastVotedAt: string | null;
}

interface CommitteeReportApplicationRow {
  id: string;
  reference: string;
  caseCode: string;
  type: string;
  isGoods: boolean;
  requestedAmount: number;
  requestedItems?: RequestedGoodsItem[];
  requestedSummary: string;
  status: string;
  studentName: string;
  registrationNumber: string;
  semesterCode: string;
  approvals: number;
  declines: number;
  threshold: number;
  submittedAt: string | null;
}

interface CommitteeReportSummary {
  generatedAt: string;
  category: CommitteeReportCategory;
  metrics: CommitteeReportMetrics;
  memberActivity: CommitteeMemberParticipation[];
  recentDecisions: CommitteeReportApplicationRow[];
}

interface ReportDefinition {
  type: CommitteeReportType;
  title: string;
  tag: string;
  description: string;
  icon: typeof BarChart3;
  stat: (metrics: CommitteeReportMetrics) => string;
}

const REPORT_DEFINITIONS: ReadonlyArray<ReportDefinition> = [
  {
    type: 'activity',
    title: 'Committee executive activity report',
    tag: 'Executive brief',
    description:
      'Complete summary of reviewed student applications, 2-of-3 quorum outcomes, cash & physical goods breakdown, and reviewer participation.',
    icon: BarChart3,
    stat: (m) => `${m.totalApplications.toLocaleString()} ${m.totalApplications === 1 ? 'case' : 'cases'}`,
  },
  {
    type: 'decisions',
    title: '2-of-3 votes & rationales register',
    tag: 'Decision log',
    description:
      'Every independent vote cast by each committee member alongside written decision rationales, checked eligibility criteria, and timestamps.',
    icon: ClipboardCheck,
    stat: (m) => `${m.totalVotesCast.toLocaleString()} ${m.totalVotesCast === 1 ? 'vote' : 'votes'}`,
  },
  {
    type: 'commitments',
    title: 'Approved funding & goods commitments',
    tag: 'Commitments',
    description:
      'Approved Tuition and Upkeep allocations (with KES totals) plus approved Physical goods items and quantities ready for release.',
    icon: HandCoins,
    stat: (m) => `${m.approvedCount.toLocaleString()} approved`,
  },
  {
    type: 'members',
    title: 'Committee member participation report',
    tag: 'Governance',
    description:
      'Seat occupancy and voting participation across the 3-member committee, including individual approval/rejection counts and last vote date.',
    icon: Users,
    stat: (m) => `${m.activeMembersCount} / 3 active`,
  },
];

const CATEGORY_OPTIONS: ReadonlyArray<{ value: CommitteeReportCategory; label: string }> = [
  { value: 'ALL', label: 'All requests (Cash & Physical goods)' },
  { value: 'CASH', label: 'Cash assistance only (Tuition & Upkeep)' },
  { value: 'GOODS', label: 'Physical goods only' },
];

const formatDate = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

export function CommitteeReportsPage() {
  const categoryId = useId();
  const tableCaptionId = useId();

  const [category, setCategory] = useState<CommitteeReportCategory>('ALL');
  const [summary, setSummary] = useState<CommitteeReportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const refresh = useCallback(() => {
    setReloadKey((count) => count + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    approvalsApi
      .reportsSummary(category)
      .then((response) => {
        if (!active) return;
        setSummary((response as { report?: CommitteeReportSummary }).report ?? null);
      })
      .catch((cause: unknown) => {
        if (active) setError(getErrorMessage(cause, 'Failed to load committee report summary.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [category, reloadKey]);

  const handleDownload = useCallback(
    async (reportType: CommitteeReportType, format: CommitteeReportFormat) => {
      const key = `${reportType}:${format}`;
      setDownloadingKey(key);
      setDownloadError(null);
      setDownloadMessage(null);
      try {
        const filename = await approvalsApi.downloadReport(reportType, format, category);
        setDownloadMessage(`Downloaded ${filename}.`);
      } catch (cause: unknown) {
        setDownloadError(getErrorMessage(cause, 'Failed to generate committee report.'));
      } finally {
        setDownloadingKey(null);
      }
    },
    [category]
  );

  const metrics = summary?.metrics ?? null;

  return (
    <main className="portal-page committee-page committee-reports-page">
      <header className="cq-header">
        <div className="cq-header__copy">
          <p className="section-kicker">Committee reporting</p>
          <h1>Committee activity &amp; decision reports.</h1>
          <p className="cq-header__lead">
            Generate executive PDF summaries or CSV spreadsheets documenting all 2-of-3 committee votes, rationales, approved cash commitments, and physical goods allocations.
          </p>
        </div>

        <div className="cr-header-actions">
          <button
            type="button"
            className="primary-button cr-action-btn"
            disabled={downloadingKey !== null || loading}
            onClick={() => void handleDownload('activity', 'pdf')}
          >
            <Download size={15} aria-hidden="true" />
            <span>
              {downloadingKey === 'activity:pdf' ? 'Generating PDF…' : 'Download executive PDF'}
            </span>
          </button>
          <button
            type="button"
            className="secondary-button cr-action-btn"
            onClick={refresh}
            disabled={loading}
          >
            <RefreshCw size={15} className={loading ? 'cq-spin' : undefined} aria-hidden="true" />
            <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
      </header>

      <section className="cr-scope-bar" aria-label="Report filters">
        <div className="cq-field cr-scope-field">
          <label htmlFor={categoryId}>Report scope</label>
          <select
            id={categoryId}
            name="reportCategory"
            className="cq-select"
            value={category}
            onChange={(event) => setCategory(event.target.value as CommitteeReportCategory)}
          >
            {CATEGORY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <p className="cr-scope-hint">
          Applies to both on-screen totals below and every PDF or CSV file you download.
        </p>
      </section>

      {error && (
        <div role="alert" className="cr-banner cr-banner--danger">
          <AlertTriangle size={17} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {downloadMessage && (
        <div role="status" className="cr-banner cr-banner--success">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{downloadMessage}</span>
        </div>
      )}
      {downloadError && (
        <div role="alert" className="cr-banner cr-banner--danger">
          <AlertTriangle size={17} aria-hidden="true" />
          <span>{downloadError}</span>
        </div>
      )}

      {metrics && (
        <section className="cd-kpi-grid" aria-label="Committee reporting totals">
          <article className="cd-kpi-card cd-kpi-card--primary">
            <div className="cd-kpi-card__head">
              <span>Total cases tracked</span>
              <span className="cd-kpi-card__icon" aria-hidden="true">
                <BarChart3 size={16} />
              </span>
            </div>
            <strong>{metrics.totalApplications.toLocaleString()}</strong>
            <small>
              {metrics.cashCount} cash · {metrics.goodsCount} physical goods
            </small>
          </article>

          <article className="cd-kpi-card">
            <div className="cd-kpi-card__head">
              <span>Approved by quorum</span>
              <span className="cd-kpi-card__icon is-success" aria-hidden="true">
                <CheckCircle2 size={16} />
              </span>
            </div>
            <strong>{metrics.approvedCount.toLocaleString()}</strong>
            <small>{metrics.declinedCount} declined / rejected</small>
          </article>

          <article className="cd-kpi-card">
            <div className="cd-kpi-card__head">
              <span>Cash committed</span>
              <span className="cd-kpi-card__icon is-gold" aria-hidden="true">
                <Wallet size={16} />
              </span>
            </div>
            <strong>KES {metrics.totalCashCommitted.toLocaleString()}</strong>
            <small>
              {metrics.approvedGoodsCount} goods{' '}
              {metrics.approvedGoodsCount === 1 ? 'request' : 'requests'} approved
            </small>
          </article>

          <article className="cd-kpi-card">
            <div className="cd-kpi-card__head">
              <span>Independent votes</span>
              <span className="cd-kpi-card__icon is-info" aria-hidden="true">
                <Users size={16} />
              </span>
            </div>
            <strong>{metrics.totalVotesCast.toLocaleString()}</strong>
            <small>{metrics.activeMembersCount} of 3 committee seats active</small>
          </article>
        </section>
      )}

      <section className="cr-section" aria-labelledby="cr-exports-heading">
        <div className="cr-section__head">
          <div>
            <p className="section-kicker">Export library</p>
            <h2 id="cr-exports-heading">Download committee reports</h2>
          </div>
        </div>

        <div className="cr-cards-grid">
          {REPORT_DEFINITIONS.map((report) => {
            const Icon = report.icon;
            const pdfBusy = downloadingKey === `${report.type}:pdf`;
            const csvBusy = downloadingKey === `${report.type}:csv`;
            return (
              <article key={report.type} className="cr-report-card">
                <div className="cr-report-card__body">
                  <div className="cr-report-card__top">
                    <span className="cr-report-card__icon" aria-hidden="true">
                      <Icon size={18} strokeWidth={1.9} />
                    </span>
                    <div className="cr-report-card__tags">
                      <span className="cr-tag">{report.tag}</span>
                      {metrics && <span className="cr-stat-chip">{report.stat(metrics)}</span>}
                    </div>
                  </div>
                  <h3>{report.title}</h3>
                  <p>{report.description}</p>
                </div>

                <div className="cr-report-card__footer">
                  <span className="cr-report-card__meta">Live PDF &amp; CSV</span>
                  <div className="cr-report-card__actions">
                    <button
                      type="button"
                      className="primary-button cr-dl-btn"
                      disabled={downloadingKey !== null}
                      onClick={() => void handleDownload(report.type, 'pdf')}
                    >
                      <FileText size={14} aria-hidden="true" />
                      <span>{pdfBusy ? 'Generating…' : 'Download PDF'}</span>
                    </button>
                    <button
                      type="button"
                      className="secondary-button cr-dl-btn"
                      disabled={downloadingKey !== null}
                      onClick={() => void handleDownload(report.type, 'csv')}
                    >
                      <FileSpreadsheet size={14} aria-hidden="true" />
                      <span>{csvBusy ? 'Generating…' : 'Download CSV'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {summary && (
        <>
          <section className="cr-section" aria-labelledby="cr-members-heading">
            <div className="cr-section__head">
              <div>
                <p className="section-kicker">2-of-3 quorum participation</p>
                <h2 id="cr-members-heading">Committee member activity summary</h2>
              </div>
            </div>

            <div className="cr-members-grid">
              {summary.memberActivity.map((member) => (
                <article key={member.seat} className="cr-member-card">
                  <div className="cr-member-card__head">
                    <div>
                      <span className="cr-member-card__slot">{member.slotLabel}</span>
                      <strong>{member.memberName}</strong>
                      <small>{member.memberEmail}</small>
                    </div>
                    <span
                      className={`committee-status-pill committee-status-pill--${
                        member.status === 'ACTIVE' ? 'approved' : 'submitted'
                      }`}
                    >
                      {member.status}
                    </span>
                  </div>
                  <dl className="cr-member-card__stats">
                    <div>
                      <dt>Total votes</dt>
                      <dd>{member.totalVotes}</dd>
                    </div>
                    <div>
                      <dt>Approved</dt>
                      <dd>{member.approvals}</dd>
                    </div>
                    <div>
                      <dt>Rejected</dt>
                      <dd>{member.declines}</dd>
                    </div>
                    <div>
                      <dt>Last vote</dt>
                      <dd>{formatDate(member.lastVotedAt)}</dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          </section>

          <section className="cr-section" aria-labelledby="cr-preview-heading">
            <div className="cr-section__head">
              <div>
                <p className="section-kicker">Live ledger preview</p>
                <h2 id="cr-preview-heading">Recent committee decisions included in exports</h2>
              </div>
              <Link to="/committee/review" className="cr-text-link">
                <span>Open review queue</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </div>

            {summary.recentDecisions.length === 0 ? (
              <div className="cq-empty-card">
                <h2>No applications match this report scope yet</h2>
                <p>
                  Once students submit requests and committee members review them, they will appear here and inside every exported report.
                </p>
              </div>
            ) : (
              <div className="cq-table-card">
                <div
                  tabIndex={0}
                  role="region"
                  aria-labelledby={tableCaptionId}
                  className="cq-table-wrap"
                >
                  <table className="cq-table">
                    <caption id={tableCaptionId} className="cc-sr-only">
                      Recent committee decisions preview
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Case &amp; student</th>
                        <th scope="col">Category</th>
                        <th scope="col">Requested</th>
                        <th scope="col">Status &amp; quorum</th>
                        <th scope="col">Date</th>
                        <th scope="col" className="cq-col-action">
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.recentDecisions.map((row) => (
                        <tr key={row.id} className="cq-row">
                          <th scope="row" className="cq-cell-case">
                            <Link to={`/committee/review/${row.id}`} className="cq-case-link">
                              <strong>{row.caseCode}</strong>
                            </Link>
                            <span className="cq-student-meta">
                              {row.studentName} · {row.registrationNumber}
                            </span>
                          </th>
                          <td data-label="Category">
                            <span
                              className={`cq-type-pill ${
                                row.isGoods ? 'cq-type-pill--goods' : 'cq-type-pill--cash'
                              }`}
                            >
                              {row.isGoods ? (
                                <Package size={13} aria-hidden="true" />
                              ) : (
                                <Wallet size={13} aria-hidden="true" />
                              )}
                              <span>
                                {row.isGoods
                                  ? 'Physical goods'
                                  : `Cash · ${formatSupportType(row.type)}`}
                              </span>
                            </span>
                          </td>
                          <td data-label="Requested" className="cq-cell-requested">
                            <strong className="cq-requested-val">
                              {row.requestedSummary || formatApplicationRequest(row)}
                            </strong>
                            <span className="cq-semester-sub">{row.semesterCode}</span>
                          </td>
                          <td data-label="Status">
                            <span
                              className={`committee-status-pill committee-status-pill--${row.status.toLowerCase()}`}
                            >
                              {row.status.replaceAll('_', ' ')}
                            </span>
                            <span className="cq-quorum-sub">
                              {row.approvals}/{row.threshold} approved · {row.declines}/
                              {row.threshold} rejected
                            </span>
                          </td>
                          <td data-label="Date" className="cq-cell-date">
                            <span>{formatDate(row.submittedAt)}</span>
                          </td>
                          <td data-label="Action" className="cq-cell-action">
                            <Link to={`/committee/review/${row.id}`} className="cq-review-cta">
                              <span>Inspect</span>
                              <ArrowRight size={14} aria-hidden="true" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
