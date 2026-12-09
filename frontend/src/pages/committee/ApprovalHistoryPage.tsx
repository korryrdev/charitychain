import { Link } from 'react-router-dom';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  FileBarChart2,
  History,
  Inbox,
  Package,
  RefreshCw,
  RotateCcw,
  Wallet,
  XCircle,
} from 'lucide-react';
import { SearchInput } from '../../components/forms/SearchInput';
import {
  approvalsApi,
  type CommitteeReportCategory,
} from '../../features/committeeApprovals/services/approvals.api';
import {
  formatApplicationRequest,
  formatSupportType,
  type RequestedGoodsItem,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { useDebounce } from '../../hooks/useDebounce';
import { getErrorMessage } from '../../services/errorMapper';

interface ApprovalHistoryItem {
  id: string;
  reference: string;
  type?: string;
  requestedAmount?: string | number;
  requestedItems?: RequestedGoodsItem[];
  status: string;
  version: number;
  submittedAt?: string | null;
  completedAt?: string | null;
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

const HISTORY_STATUSES = new Set([
  'AWAITING_APPROVALS',
  'APPROVED',
  'DECLINED',
  'REJECTED',
  'DISBURSEMENT_PENDING',
  'FUNDED',
]);

const REQUEST_TYPE_OPTIONS: ReadonlyArray<{ value: CommitteeReportCategory; label: string }> = [
  { value: 'ALL', label: 'All requests (Cash & Physical goods)' },
  { value: 'CASH', label: 'Cash assistance (Tuition & Upkeep)' },
  { value: 'GOODS', label: 'Physical goods' },
];

const STAGE_OPTIONS = [
  { value: 'ALL', label: 'All recorded processes' },
  { value: 'AWAITING_APPROVALS', label: 'Awaiting 2-of-3 votes' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'DISBURSEMENT_PENDING', label: 'Disbursement pending' },
  { value: 'FUNDED', label: 'Funded' },
  { value: 'DECLINED', label: 'Declined' },
  { value: 'REJECTED', label: 'Rejected' },
] as const;

const isGoods = (item: Pick<ApprovalHistoryItem, 'type'>): boolean =>
  (item.type ?? '').toUpperCase() === 'GOODS';

const caseRef = (item: Pick<ApprovalHistoryItem, 'reference'>): string =>
  `CASE-${item.reference.slice(-8)}`;

const formatDate = (iso?: string | null): string =>
  iso
    ? new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

export function ApprovalHistoryPage() {
  const baseId = useId();
  const typeSelectId = `${baseId}-history-type`;
  const stageSelectId = `${baseId}-history-stage`;
  const tableCaptionId = `${baseId}-history-caption`;

  const [items, setItems] = useState<ApprovalHistoryItem[]>([]);
  const [requestType, setRequestType] = useState<CommitteeReportCategory>('ALL');
  const [filter, setFilter] = useState<string>('ALL');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const debouncedQuery = useDebounce(query, 150).trim().toLowerCase();

  const refresh = useCallback(() => {
    setReloadKey((count) => count + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    approvalsApi
      .queue({ pageSize: 100 })
      .then(({ items: value }) => {
        if (!active) return;
        setItems(
          ((value ?? []) as ApprovalHistoryItem[]).filter((item) =>
            HISTORY_STATUSES.has(item.status)
          )
        );
      })
      .catch((cause: unknown) => {
        if (active) setError(getErrorMessage(cause, 'Failed to load approval history.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const stats = useMemo(() => {
    const awaiting = items.filter((i) => i.status === 'AWAITING_APPROVALS').length;
    const approved = items.filter((i) =>
      ['APPROVED', 'DISBURSEMENT_PENDING', 'FUNDED'].includes(i.status)
    ).length;
    const declined = items.filter((i) => ['DECLINED', 'REJECTED'].includes(i.status)).length;
    const cashCount = items.filter((i) => !isGoods(i)).length;
    const goodsCount = items.filter((i) => isGoods(i)).length;
    const finalized = approved + declined;
    const approvalRate = finalized > 0 ? Math.round((approved / finalized) * 100) : 0;
    return {
      total: items.length,
      awaiting,
      approved,
      declined,
      cashCount,
      goodsCount,
      approvalRate,
    };
  }, [items]);

  const visibleItems = useMemo(
    () =>
      items.filter((application) => {
        if (requestType === 'CASH' && isGoods(application)) return false;
        if (requestType === 'GOODS' && !isGoods(application)) return false;
        if (filter !== 'ALL' && application.status !== filter) return false;
        if (!debouncedQuery) return true;
        return `${caseRef(application)} ${application.reference ?? ''} ${application.student?.fullName ?? ''} ${application.student?.registrationNumber ?? ''} ${application.type ?? ''} ${formatSupportType(application.type)} ${application.status ?? ''} ${application.semester?.code ?? ''} ${formatApplicationRequest(application)}`
          .toLowerCase()
          .includes(debouncedQuery);
      }),
    [items, requestType, filter, debouncedQuery]
  );

  const hasActiveFilters =
    requestType !== 'ALL' || filter !== 'ALL' || query.trim().length > 0;

  const resetFilters = () => {
    setRequestType('ALL');
    setFilter('ALL');
    setQuery('');
  };

  const handleExportPdf = async () => {
    setDownloading(true);
    setDownloadMessage(null);
    setError(null);
    try {
      const filename = await approvalsApi.downloadReport('decisions', 'pdf', requestType);
      setDownloadMessage(`Downloaded ${filename}.`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to export decision history PDF.'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <main className="portal-page committee-page committee-queue-page">
      <header className="cq-header">
        <div className="cq-header__copy">
          <p className="section-kicker">Decision history</p>
          <h1>Open and finalized 2-of-3 committee decisions.</h1>
          <p className="cq-header__lead">
            Every case retains its versioned decision log, independent member votes, and evidence digest; material edits invalidate prior signatures rather than altering signed decisions.
          </p>
        </div>

        <div className="cd-header-actions">
          <button
            type="button"
            className="primary-button cd-btn"
            disabled={downloading || loading}
            onClick={() => void handleExportPdf()}
          >
            <Download size={15} aria-hidden="true" />
            <span>{downloading ? 'Exporting PDF…' : 'Export decisions PDF'}</span>
          </button>
          <Link to="/committee/reports" className="secondary-button cd-btn">
            <FileBarChart2 size={15} aria-hidden="true" />
            <span>All reports</span>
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

      {downloadMessage && (
        <div className="cr-banner cr-banner--success" role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{downloadMessage}</span>
        </div>
      )}
      {error && (
        <div className="cr-banner cr-banner--danger" role="alert">
          <AlertTriangle size={17} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <section className="cd-kpi-grid" aria-label="Decision history overview">
        <article className="cd-kpi-card cd-kpi-card--primary">
          <div className="cd-kpi-card__head">
            <span>Recorded processes</span>
            <span className="cd-kpi-card__icon" aria-hidden="true">
              <History size={16} />
            </span>
          </div>
          <strong>{stats.total.toLocaleString()}</strong>
          <small>
            {stats.cashCount} cash · {stats.goodsCount} physical goods
          </small>
        </article>

        <article className="cd-kpi-card">
          <div className="cd-kpi-card__head">
            <span>Awaiting 2-of-3 votes</span>
            <span className="cd-kpi-card__icon is-info" aria-hidden="true">
              <Clock size={16} />
            </span>
          </div>
          <strong>{stats.awaiting.toLocaleString()}</strong>
          <small>Open voting rounds in progress</small>
        </article>

        <article className="cd-kpi-card">
          <div className="cd-kpi-card__head">
            <span>Approved / funded</span>
            <span className="cd-kpi-card__icon is-success" aria-hidden="true">
              <CheckCircle2 size={16} />
            </span>
          </div>
          <strong>{stats.approved.toLocaleString()}</strong>
          <small>
            {stats.approved + stats.declined > 0
              ? `${stats.approvalRate}% of finalized decisions`
              : 'No finalized rounds yet'}
          </small>
        </article>

        <article className="cd-kpi-card">
          <div className="cd-kpi-card__head">
            <span>Declined / rejected</span>
            <span className="cd-kpi-card__icon is-danger" aria-hidden="true">
              <XCircle size={16} />
            </span>
          </div>
          <strong>{stats.declined.toLocaleString()}</strong>
          <small>Declined by committee quorum</small>
        </article>
      </section>

      <section className="cq-toolbar-card" aria-label="Filter decision history">
        <div className="cq-toolbar-grid">
          <div className="cq-field">
            <label htmlFor={typeSelectId}>Request type</label>
            <select
              id={typeSelectId}
              name="historyType"
              className="cq-select"
              value={requestType}
              onChange={(event) => setRequestType(event.target.value as CommitteeReportCategory)}
            >
              {REQUEST_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cq-field">
            <label htmlFor={stageSelectId}>Stage</label>
            <select
              id={stageSelectId}
              name="historyStage"
              className="cq-select"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              {STAGE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cq-field cq-field--search">
            <span className="cq-field__label-spacer" aria-hidden="true">
              Search decisions
            </span>
            <SearchInput
              id="committee-history-search"
              label="Search decisions"
              value={query}
              onChange={setQuery}
              placeholder="Search student, reg no, case code, item, or semester…"
            />
          </div>
        </div>

        <div className="cq-toolbar-meta" role="status" aria-live="polite">
          <span>
            Showing <strong>{visibleItems.length}</strong> of <strong>{items.length}</strong>{' '}
            recorded {items.length === 1 ? 'process' : 'processes'}
          </span>
          {hasActiveFilters && (
            <button type="button" className="cq-reset-btn" onClick={resetFilters}>
              <RotateCcw size={13} aria-hidden="true" />
              <span>Reset filters</span>
            </button>
          )}
        </div>
      </section>

      {loading && items.length === 0 ? (
        <section className="cq-state-card" role="status">
          <p className="loading-state">Loading approval history…</p>
        </section>
      ) : visibleItems.length > 0 ? (
        <section className="cq-table-card">
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={tableCaptionId}
            className="cq-table-wrap"
          >
            <table className="cq-table">
              <caption id={tableCaptionId} className="cc-sr-only">
                Committee decision and approval history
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
                {visibleItems.map((application) => {
                  const goods = isGoods(application);
                  const quorum = application.committeeQuorum;
                  return (
                    <tr key={application.id} className="cq-row">
                      <th scope="row" className="cq-cell-case">
                        <Link
                          to={`/committee/review/${application.id}`}
                          className="cq-case-link cq-case-link--block"
                        >
                          <span className="cq-case-title-row">
                            <strong>{caseRef(application)}</strong>
                            <span className="cq-version-chip">v{application.version}</span>
                          </span>
                          {application.student?.fullName && (
                            <span className="cq-student-meta">
                              <span>{application.student.fullName}</span>
                              {application.student.registrationNumber
                                ? ` · ${application.student.registrationNumber}`
                                : ''}
                            </span>
                          )}
                        </Link>
                      </th>

                      <td data-label="Category">
                        <span
                          className={`cq-type-pill ${
                            goods ? 'cq-type-pill--goods' : 'cq-type-pill--cash'
                          }`}
                        >
                          {goods ? (
                            <Package size={13} aria-hidden="true" />
                          ) : (
                            <Wallet size={13} aria-hidden="true" />
                          )}
                          <span>
                            {goods
                              ? 'Physical goods'
                              : application.type
                                ? `Cash · ${formatSupportType(application.type)}`
                                : 'Cash'}
                          </span>
                        </span>
                      </td>

                      <td data-label="Requested" className="cq-cell-requested">
                        <strong className="cq-requested-val">
                          {application.type === 'GOODS' || application.requestedAmount !== undefined
                            ? formatApplicationRequest(application)
                            : '—'}
                        </strong>
                        {application.semester?.code && (
                          <span className="cq-semester-sub">{application.semester.code}</span>
                        )}
                      </td>

                      <td data-label="Status">
                        <span
                          className={`committee-status-pill committee-status-pill--${application.status.toLowerCase()}`}
                        >
                          {application.status.replaceAll('_', ' ')}
                        </span>
                        {quorum && (
                          <span className="cq-quorum-sub">
                            {quorum.approvals}/{quorum.threshold} approved · {quorum.declines}/
                            {quorum.threshold} rejected
                          </span>
                        )}
                      </td>

                      <td data-label="Date" className="cq-cell-date">
                        <span>
                          {formatDate(
                            application.completedAt ?? application.submittedAt ?? application.createdAt
                          )}
                        </span>
                      </td>

                      <td data-label="Action" className="cq-cell-action">
                        <Link
                          to={`/committee/review/${application.id}`}
                          className="cq-review-cta"
                        >
                          <span>Inspect case</span>
                          <ArrowRight size={14} aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        !error && (
          <section className="cq-empty-card">
            <span className="cq-empty-card__icon" aria-hidden="true">
              <Inbox size={24} strokeWidth={1.7} />
            </span>
            <h2>
              {items.length
                ? 'No approval processes match this filter'
                : 'No recorded approval processes yet'}
            </h2>
            <p>
              {items.length
                ? 'Try resetting your request type, stage, or search term.'
                : 'Once committee members cast independent 2-of-3 votes on student applications, the full decision log will appear here.'}
            </p>
            {hasActiveFilters ? (
              <button type="button" className="secondary-button" onClick={resetFilters}>
                Reset filters
              </button>
            ) : (
              <Link to="/committee/review" className="primary-button cd-btn">
                <span>Open review queue</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            )}
          </section>
        )
      )}
    </main>
  );
}
