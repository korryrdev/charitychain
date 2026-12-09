import { Link } from 'react-router-dom';
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Download,
  FileBarChart2,
  HandCoins,
  Inbox,
  Package,
  RefreshCw,
  RotateCcw,
  Wallet,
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

interface ApprovedCommitment {
  id: string;
  reference: string;
  type: string;
  status: string;
  requestedAmount: string | number;
  requestedItems?: RequestedGoodsItem[];
  submittedAt?: string | null;
  completedAt?: string | null;
  createdAt?: string;
  student?: {
    fullName?: string;
    registrationNumber?: string;
    programme?: string;
  };
  semester: {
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

const COMMITMENT_STATUSES = new Set(['APPROVED', 'DISBURSEMENT_PENDING', 'FUNDED']);

const REQUEST_TYPE_OPTIONS: ReadonlyArray<{ value: CommitteeReportCategory; label: string }> = [
  { value: 'ALL', label: 'All commitments (Cash & Physical goods)' },
  { value: 'CASH', label: 'Cash assistance (Tuition & Upkeep)' },
  { value: 'GOODS', label: 'Physical goods' },
];

const STAGE_OPTIONS = [
  { value: 'ALL', label: 'All approved commitments' },
  { value: 'APPROVED', label: 'Approved (Ready for release)' },
  { value: 'DISBURSEMENT_PENDING', label: 'Disbursement pending' },
  { value: 'FUNDED', label: 'Funded / completed' },
] as const;

const isGoods = (item: Pick<ApprovedCommitment, 'type'>): boolean =>
  item.type.toUpperCase() === 'GOODS';

const caseRef = (item: Pick<ApprovedCommitment, 'reference'>): string =>
  `CASE-${item.reference.slice(-8)}`;

const formatDate = (iso?: string | null): string =>
  iso
    ? new Date(iso).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })
    : '—';

export function FundingCommitmentsPage() {
  const baseId = useId();
  const typeSelectId = `${baseId}-commitment-type`;
  const stageSelectId = `${baseId}-commitment-stage`;
  const tableCaptionId = `${baseId}-commitments-caption`;

  const [items, setItems] = useState<ApprovedCommitment[]>([]);
  const [requestType, setRequestType] = useState<CommitteeReportCategory>('ALL');
  const [stage, setStage] = useState<string>('ALL');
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
          ((value ?? []) as ApprovedCommitment[]).filter((item) =>
            COMMITMENT_STATUSES.has(item.status)
          )
        );
      })
      .catch((cause: unknown) => {
        if (active) setError(getErrorMessage(cause, 'Failed to load funding commitments.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const metrics = useMemo(() => {
    const cashItems = items.filter((item) => !isGoods(item));
    const goodsItems = items.filter((item) => isGoods(item));
    const awaitingCash = cashItems.filter(
      (item) => item.status === 'APPROVED' || item.status === 'DISBURSEMENT_PENDING'
    );
    const fundedCash = cashItems.filter((item) => item.status === 'FUNDED');
    const awaitingTotal = awaitingCash.reduce((sum, item) => sum + Number(item.requestedAmount ?? 0), 0);
    const fundedTotal = fundedCash.reduce((sum, item) => sum + Number(item.requestedAmount ?? 0), 0);
    const goodsUnits = goodsItems.reduce(
      (sum, item) =>
        sum + (item.requestedItems ?? []).reduce((u, entry) => u + Number(entry.quantity ?? 1), 0),
      0
    );
    return {
      totalCount: items.length,
      cashCount: cashItems.length,
      goodsCount: goodsItems.length,
      awaitingCashCount: awaitingCash.length,
      fundedCashCount: fundedCash.length,
      awaitingTotal,
      fundedTotal,
      goodsUnits,
    };
  }, [items]);

  const filteredItems = useMemo(
    () =>
      items.filter((application) => {
        if (requestType === 'CASH' && isGoods(application)) return false;
        if (requestType === 'GOODS' && !isGoods(application)) return false;
        if (stage !== 'ALL' && application.status !== stage) return false;
        if (!debouncedQuery) return true;
        return `${caseRef(application)} ${application.reference ?? ''} ${application.student?.fullName ?? ''} ${application.student?.registrationNumber ?? ''} ${application.type ?? ''} ${formatSupportType(application.type)} ${application.status ?? ''} ${application.semester?.code ?? ''} ${formatApplicationRequest(application)}`
          .toLowerCase()
          .includes(debouncedQuery);
      }),
    [items, requestType, stage, debouncedQuery]
  );

  const hasActiveFilters =
    requestType !== 'ALL' || stage !== 'ALL' || query.trim().length > 0;

  const resetFilters = () => {
    setRequestType('ALL');
    setStage('ALL');
    setQuery('');
  };

  const handleExportPdf = async () => {
    setDownloading(true);
    setDownloadMessage(null);
    setError(null);
    try {
      const filename = await approvalsApi.downloadReport('commitments', 'pdf', requestType);
      setDownloadMessage(`Downloaded ${filename}.`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to export commitments PDF.'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <main className="portal-page committee-page committee-queue-page">
      <header className="cq-header">
        <div className="cq-header__copy">
          <p className="section-kicker">Funding commitments</p>
          <h1>Approved cash &amp; physical goods commitments.</h1>
          <p className="cq-header__lead">
            Track every 2-of-3 committee-approved Tuition, Upkeep, and Physical goods request from approval through disbursement or campus store handover.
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
            <span>{downloading ? 'Exporting PDF…' : 'Export commitments PDF'}</span>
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

      <section className="cd-kpi-grid" aria-label="Approved commitment totals">
        <article className="cd-kpi-card cd-kpi-card--primary">
          <div className="cd-kpi-card__head">
            <span>Awaiting cash payout</span>
            <span className="cd-kpi-card__icon" aria-hidden="true">
              <Clock size={16} />
            </span>
          </div>
          <strong>KES {metrics.awaitingTotal.toLocaleString()}</strong>
          <small>
            {metrics.awaitingCashCount} approved cash{' '}
            {metrics.awaitingCashCount === 1 ? 'application' : 'applications'}
          </small>
        </article>

        <article className="cd-kpi-card">
          <div className="cd-kpi-card__head">
            <span>Disbursed / funded</span>
            <span className="cd-kpi-card__icon is-success" aria-hidden="true">
              <CheckCircle2 size={16} />
            </span>
          </div>
          <strong>KES {metrics.fundedTotal.toLocaleString()}</strong>
          <small>
            {metrics.fundedCashCount} funded cash{' '}
            {metrics.fundedCashCount === 1 ? 'application' : 'applications'}
          </small>
        </article>

        <article className="cd-kpi-card">
          <div className="cd-kpi-card__head">
            <span>Approved physical goods</span>
            <span className="cd-kpi-card__icon is-info" aria-hidden="true">
              <Package size={16} />
            </span>
          </div>
          <strong>
            {metrics.goodsUnits.toLocaleString()}{' '}
            {metrics.goodsUnits === 1 ? 'unit' : 'units'}
          </strong>
          <small>
            {metrics.goodsCount} approved goods{' '}
            {metrics.goodsCount === 1 ? 'request' : 'requests'}
          </small>
        </article>

        <article className="cd-kpi-card">
          <div className="cd-kpi-card__head">
            <span>Total commitments</span>
            <span className="cd-kpi-card__icon is-gold" aria-hidden="true">
              <HandCoins size={16} />
            </span>
          </div>
          <strong>{metrics.totalCount.toLocaleString()}</strong>
          <small>
            {metrics.cashCount} cash · {metrics.goodsCount} physical goods
          </small>
        </article>
      </section>

      <section className="cq-toolbar-card" aria-label="Filter approved commitments">
        <div className="cq-toolbar-grid">
          <div className="cq-field">
            <label htmlFor={typeSelectId}>Request type</label>
            <select
              id={typeSelectId}
              name="commitmentType"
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
            <label htmlFor={stageSelectId}>Fulfillment stage</label>
            <select
              id={stageSelectId}
              name="commitmentStage"
              className="cq-select"
              value={stage}
              onChange={(event) => setStage(event.target.value)}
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
              Search commitments
            </span>
            <SearchInput
              id="committee-commitments-search"
              label="Search commitments"
              value={query}
              onChange={setQuery}
              placeholder="Search student, reg no, case code, item, or semester…"
            />
          </div>
        </div>

        <div className="cq-toolbar-meta" role="status" aria-live="polite">
          <span>
            Showing <strong>{filteredItems.length}</strong> of <strong>{items.length}</strong>{' '}
            approved {items.length === 1 ? 'commitment' : 'commitments'}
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
          <p className="loading-state">Loading commitments…</p>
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
                Approved funding and physical goods commitments
              </caption>
              <thead>
                <tr>
                  <th scope="col">Case &amp; student</th>
                  <th scope="col">Category</th>
                  <th scope="col">Approved support</th>
                  <th scope="col">Status &amp; quorum</th>
                  <th scope="col">Date</th>
                  <th scope="col" className="cq-col-action">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((application) => {
                  const goods = isGoods(application);
                  const quorum = application.committeeQuorum;
                  return (
                    <tr key={application.id} className="cq-row">
                      <th scope="row" className="cq-cell-case">
                        <Link
                          to={`/committee/review/${application.id}`}
                          className="cq-case-link cq-case-link--block"
                        >
                          <strong>{caseRef(application)}</strong>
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
                            {goods ? 'Physical goods' : `Cash · ${formatSupportType(application.type)}`}
                          </span>
                        </span>
                      </td>

                      <td data-label="Approved support" className="cq-cell-requested">
                        <strong className="cq-requested-val">
                          {formatApplicationRequest(application)}
                        </strong>
                        <span className="cq-semester-sub">{application.semester.code}</span>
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
                ? 'No commitments match your filters'
                : 'No approved commitments are recorded yet'}
            </h2>
            <p>
              {items.length
                ? 'Try resetting your request type, stage, or search term.'
                : 'Once applications reach 2-of-3 committee approval, cash allocations and physical goods commitments will appear here.'}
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
