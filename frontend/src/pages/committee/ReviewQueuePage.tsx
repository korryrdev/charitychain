import { Link } from 'react-router-dom';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  ArrowRight,
  ClipboardList,
  Inbox,
  Package,
  RefreshCw,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import { SearchInput } from '../../components/forms/SearchInput';
import { approvalsApi } from '../../features/committeeApprovals/services/approvals.api';
import {
  formatApplicationRequest,
  formatSupportType,
  type RequestedGoodsItem,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { useDebounce } from '../../hooks/useDebounce';
import { getErrorMessage } from '../../services/errorMapper';

interface ReviewQueueApplication {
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
    programme?: string;
  };
  semester?: {
    code: string;
    name?: string;
  };
  committeeQuorum?: {
    threshold: number;
    approvals: number;
    declines: number;
    outcome: 'APPROVED' | 'DECLINED' | 'OPEN';
  } | null;
}

type RequestCategoryFilter = 'ALL' | 'CASH' | 'GOODS';

const ACTIONABLE_STATUSES = new Set([
  'SUBMITTED',
  'VETTING',
  'MANUAL_REVIEW',
  'VERIFIED',
  'AWAITING_APPROVALS',
]);

const REQUEST_TYPE_OPTIONS: ReadonlyArray<{ value: RequestCategoryFilter; label: string }> = [
  { value: 'ALL', label: 'All requests (Cash & Physical goods)' },
  { value: 'CASH', label: 'Cash assistance (Tuition & Upkeep)' },
  { value: 'GOODS', label: 'Physical goods' },
];

const STATUS_OPTIONS = [
  { value: 'ACTIONABLE', label: 'Needs committee action (All active)' },
  { value: 'SUBMITTED', label: 'Submitted (Awaiting committee review)' },
  { value: 'AWAITING_APPROVALS', label: 'Awaiting 2-of-3 votes' },
  { value: 'MANUAL_REVIEW', label: 'Manual review' },
  { value: 'VERIFIED', label: 'Verified' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'DISBURSEMENT_PENDING', label: 'Disbursement pending' },
  { value: 'FUNDED', label: 'Funded' },
  { value: 'DECLINED', label: 'Declined' },
  { value: 'REJECTED', label: 'Rejected' },
  { value: 'ALL', label: 'All submitted applications' },
] as const;

const caseRef = (application: Pick<ReviewQueueApplication, 'reference'>): string =>
  `CASE-${application.reference.slice(-8)}`;

const formatDate = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

const isGoodsRequest = (application: Pick<ReviewQueueApplication, 'type'>): boolean =>
  application.type.toUpperCase() === 'GOODS';

export function ReviewQueuePage() {
  const baseId = useId();
  const typeSelectId = `${baseId}-request-type`;
  const statusSelectId = `${baseId}-status`;
  const tableCaptionId = `${baseId}-queue-caption`;

  const [items, setItems] = useState<ReviewQueueApplication[]>([]);
  const [requestType, setRequestType] = useState<RequestCategoryFilter>('ALL');
  const [status, setStatus] = useState<string>('ACTIONABLE');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const debouncedQuery = useDebounce(query, 150).trim().toLowerCase();

  const refresh = useCallback(() => {
    setReloadKey((count) => count + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const serverFilter =
      status === 'ACTIONABLE' || status === 'ALL' ? { pageSize: 100 } : { status, pageSize: 100 };
    approvalsApi
      .queue(serverFilter)
      .then(({ items: value }) => {
        if (!active) return;
        const all = ((value ?? []) as ReviewQueueApplication[]).filter(
          (application) => application.status !== 'DRAFT' && application.status !== 'CANCELLED'
        );
        setItems(
          status === 'ACTIONABLE'
            ? all.filter((application) => ACTIONABLE_STATUSES.has(application.status))
            : all
        );
      })
      .catch((cause: unknown) => {
        if (active) setError(getErrorMessage(cause, 'Failed to load review queue.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [status, reloadKey]);

  const queueCounts = useMemo(() => {
    let cashCount = 0;
    let cashTotal = 0;
    let goodsCount = 0;
    let goodsUnits = 0;
    for (const app of items) {
      if (isGoodsRequest(app)) {
        goodsCount += 1;
        goodsUnits += (app.requestedItems ?? []).reduce(
          (sum, entry) => sum + Number(entry.quantity ?? 1),
          0
        );
      } else {
        cashCount += 1;
        cashTotal += Number(app.requestedAmount ?? 0);
      }
    }
    return {
      total: items.length,
      cashCount,
      cashTotal,
      goodsCount,
      goodsUnits,
    };
  }, [items]);

  const filteredItems = useMemo(
    () =>
      items.filter((application) => {
        if (requestType === 'CASH' && isGoodsRequest(application)) return false;
        if (requestType === 'GOODS' && !isGoodsRequest(application)) return false;
        if (!debouncedQuery) return true;
        return `${caseRef(application)} ${application.reference ?? ''} ${application.student?.fullName ?? ''} ${application.student?.registrationNumber ?? ''} ${application.student?.programme ?? ''} ${application.type ?? ''} ${formatSupportType(application.type)} ${application.status ?? ''} ${application.semester?.code ?? ''} ${formatApplicationRequest(application)}`
          .toLowerCase()
          .includes(debouncedQuery);
      }),
    [items, requestType, debouncedQuery]
  );

  const hasActiveFilters =
    requestType !== 'ALL' || status !== 'ACTIONABLE' || query.trim().length > 0;

  const resetFilters = () => {
    setRequestType('ALL');
    setStatus('ACTIONABLE');
    setQuery('');
  };

  return (
    <main className="portal-page committee-page committee-queue-page">
      <header className="cq-header">
        <div className="cq-header__copy">
          <p className="section-kicker">Committee review queue</p>
          <h1>Applications ready for committee action.</h1>
          <p className="cq-header__lead">
            Filter by cash assistance or physical goods, inspect each student&rsquo;s verified university records, and cast your independent 2-of-3 vote.
          </p>
        </div>
        <button
          type="button"
          className="secondary-button cq-refresh-btn"
          onClick={refresh}
          disabled={loading}
        >
          <RefreshCw size={15} className={loading ? 'cq-spin' : undefined} aria-hidden="true" />
          <span>{loading ? 'Refreshing…' : 'Refresh queue'}</span>
        </button>
      </header>

      <section className="cq-summary-grid" aria-label="Queue breakdown by request type">
        <button
          type="button"
          className={`cq-stat-card${requestType === 'ALL' ? ' is-active' : ''}`}
          aria-pressed={requestType === 'ALL'}
          onClick={() => setRequestType('ALL')}
        >
          <div className="cq-stat-card__top">
            <span className="cq-stat-card__label">All requests</span>
            <span className="cq-stat-card__icon" aria-hidden="true">
              <ClipboardList size={17} />
            </span>
          </div>
          <strong className="cq-stat-card__value">{queueCounts.total}</strong>
          <span className="cq-stat-card__sub">
            {queueCounts.cashCount} cash · {queueCounts.goodsCount} physical goods
          </span>
        </button>

        <button
          type="button"
          className={`cq-stat-card cq-stat-card--cash${requestType === 'CASH' ? ' is-active' : ''}`}
          aria-pressed={requestType === 'CASH'}
          onClick={() => setRequestType('CASH')}
        >
          <div className="cq-stat-card__top">
            <span className="cq-stat-card__label">Cash assistance</span>
            <span className="cq-stat-card__icon" aria-hidden="true">
              <Wallet size={17} />
            </span>
          </div>
          <strong className="cq-stat-card__value">{queueCounts.cashCount}</strong>
          <span className="cq-stat-card__sub">
            {queueCounts.cashCount > 0
              ? `KES ${queueCounts.cashTotal.toLocaleString()} requested total`
              : 'Tuition & upkeep requests'}
          </span>
        </button>

        <button
          type="button"
          className={`cq-stat-card cq-stat-card--goods${requestType === 'GOODS' ? ' is-active' : ''}`}
          aria-pressed={requestType === 'GOODS'}
          onClick={() => setRequestType('GOODS')}
        >
          <div className="cq-stat-card__top">
            <span className="cq-stat-card__label">Physical goods</span>
            <span className="cq-stat-card__icon" aria-hidden="true">
              <Package size={17} />
            </span>
          </div>
          <strong className="cq-stat-card__value">{queueCounts.goodsCount}</strong>
          <span className="cq-stat-card__sub">
            {queueCounts.goodsUnits > 0
              ? `${queueCounts.goodsUnits} ${queueCounts.goodsUnits === 1 ? 'item unit' : 'item units'} requested`
              : 'In-stock store essentials'}
          </span>
        </button>
      </section>

      <section className="cq-toolbar-card" aria-label="Filter and search applications">
        <div className="cq-toolbar-grid">
          <div className="cq-field">
            <label htmlFor={typeSelectId}>Request type</label>
            <select
              id={typeSelectId}
              name="requestType"
              className="cq-select"
              value={requestType}
              onChange={(event) => setRequestType(event.target.value as RequestCategoryFilter)}
            >
              {REQUEST_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cq-field">
            <label htmlFor={statusSelectId}>Status</label>
            <select
              id={statusSelectId}
              name="status"
              className="cq-select"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="cq-field cq-field--search">
            <span className="cq-field__label-spacer" aria-hidden="true">
              Search cases
            </span>
            <SearchInput
              id="committee-queue-search"
              label="Search cases"
              value={query}
              onChange={setQuery}
              placeholder="Search student, reg no, case code, item, or semester…"
            />
          </div>
        </div>

        <div className="cq-toolbar-meta" role="status" aria-live="polite">
          <span>
            Showing <strong>{filteredItems.length}</strong> of <strong>{items.length}</strong>{' '}
            {items.length === 1 ? 'application' : 'applications'}
            {requestType === 'CASH'
              ? ' · Cash assistance only'
              : requestType === 'GOODS'
                ? ' · Physical goods only'
                : ''}
          </span>
          {hasActiveFilters && (
            <button type="button" className="cq-reset-btn" onClick={resetFilters}>
              <RotateCcw size={13} aria-hidden="true" />
              <span>Reset filters</span>
            </button>
          )}
        </div>
      </section>

      {error && (
        <p className="form-error cq-error" role="alert">
          {error}
        </p>
      )}

      {loading && items.length === 0 ? (
        <section className="cq-state-card" role="status">
          <p className="loading-state">Loading applications…</p>
        </section>
      ) : filteredItems.length > 0 ? (
        <section className="cq-table-card">
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={tableCaptionId}
            className="cq-table-wrap"
          >
            <table className="cq-table">
              <caption id={tableCaptionId} className="cc-sr-only">
                Committee review applications queue
              </caption>
              <thead>
                <tr>
                  <th scope="col">Case &amp; student</th>
                  <th scope="col">Category</th>
                  <th scope="col">Requested</th>
                  <th scope="col">Status &amp; quorum</th>
                  <th scope="col">Submitted</th>
                  <th scope="col" className="cq-col-action">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((application) => {
                  const isGoods = isGoodsRequest(application);
                  const quorum = application.committeeQuorum;
                  const studentSummary = application.student?.fullName
                    ? `${application.student.fullName}${
                        application.student.registrationNumber
                          ? ` · ${application.student.registrationNumber}`
                          : ''
                      }`
                    : '—';
                  return (
                    <tr key={application.id} className="cq-row">
                      <th scope="row" className="cq-cell-case">
                        <Link
                          to={`/committee/review/${application.id}`}
                          className="cq-case-link"
                        >
                          <strong>{caseRef(application)}</strong>
                        </Link>
                        <span className="cq-student-meta">{studentSummary}</span>
                      </th>

                      <td data-label="Category" className="cq-cell-category">
                        <span
                          className={`cq-type-pill ${
                            isGoods ? 'cq-type-pill--goods' : 'cq-type-pill--cash'
                          }`}
                        >
                          {isGoods ? (
                            <Package size={13} aria-hidden="true" />
                          ) : (
                            <Wallet size={13} aria-hidden="true" />
                          )}
                          <span>
                            {isGoods
                              ? 'Physical goods'
                              : `Cash · ${formatSupportType(application.type)}`}
                          </span>
                        </span>
                      </td>

                      <td data-label="Requested" className="cq-cell-requested">
                        <strong className="cq-requested-val">
                          {formatApplicationRequest(application)}
                        </strong>
                        {application.semester?.code && (
                          <span className="cq-semester-sub">{application.semester.code}</span>
                        )}
                      </td>

                      <td data-label="Status" className="cq-cell-status">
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

                      <td data-label="Submitted" className="cq-cell-date">
                        <span>{formatDate(application.submittedAt ?? application.createdAt)}</span>
                      </td>

                      <td data-label="Action" className="cq-cell-action">
                        <Link
                          to={`/committee/review/${application.id}`}
                          className="cq-review-cta"
                        >
                          <span>Review case</span>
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
                ? 'No applications match your current filter'
                : 'No applications are in this queue'}
            </h2>
            <p>
              {requestType === 'GOODS'
                ? 'There are no physical goods applications matching this status right now.'
                : requestType === 'CASH'
                  ? 'There are no cash (tuition or upkeep) applications matching this status right now.'
                  : items.length
                    ? 'Try clearing your search term or switching the request type or status filter.'
                    : 'Submitted student applications will appear here as soon as they are ready for committee review.'}
            </p>
            {hasActiveFilters && (
              <button type="button" className="secondary-button" onClick={resetFilters}>
                Reset filters
              </button>
            )}
          </section>
        )
      )}
    </main>
  );
}
