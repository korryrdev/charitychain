import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  HandHeart,
  Key,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { DonationStatus } from '../../features/moneyDonations/components/DonationStatus';
import { VerificationSecretDialog } from '../../features/moneyDonations/components/VerificationSecretDialog';
import { moneyDonationsApi } from '../../features/moneyDonations/services/moneyDonations.api';
import { useDebounce } from '../../hooks/useDebounce';
import { getErrorMessage } from '../../services/errorMapper';

interface DonationReceiptSummary {
  receiptNumber: string;
  evidenceDigest?: string | null;
  issuedAt?: string | null;
  voidedAt?: string | null;
}

interface DonationHistoryItem {
  id: string;
  createdAt: string;
  amount: string | number;
  currency?: string;
  channel: string;
  purpose: string;
  purposeReference?: string | null;
  status: string;
  trackingId: string;
  receipt?: DonationReceiptSummary | null;
}

interface DonationHistoryResponse {
  items?: DonationHistoryItem[];
  total?: number;
  page?: number;
  pageSize?: number;
}

interface DonationActionState {
  id: string | null;
  message: string | null;
  error: string | null;
}

type StatusFilter =
  | 'ALL'
  | 'PAYMENT_REQUESTED'
  | 'PROVIDER_PENDING'
  | 'CONFIRMED'
  | 'RECONCILED'
  | 'FAILED'
  | 'REVERSED';

type SortColumn = 'date' | 'amount' | 'status';
type SortDirection = 'ascending' | 'descending';

const STATUS_FILTERS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'PAYMENT_REQUESTED', label: 'Payment requested' },
  { value: 'PROVIDER_PENDING', label: 'Awaiting provider' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'RECONCILED', label: 'Reconciled' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'REVERSED', label: 'Reversed' },
];

const PENDING_STATUSES = new Set(['CREATED', 'PAYMENT_REQUESTED', 'PROVIDER_PENDING']);
const PAGE_SIZE = 25;
const textCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function downloadJsonFile(filename: string, payload: unknown) {
  const content = JSON.stringify(payload, null, 2);
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function downloadStatement(items: ReadonlyArray<DonationHistoryItem>) {
  const statement = {
    generatedAt: new Date().toISOString(),
    scope: 'CharityChain donor contribution statement',
    contributions: items.map(
      ({ trackingId, amount, currency, channel, purpose, status, createdAt, receipt }) => ({
        trackingId,
        amount,
        currency: currency ?? 'KES',
        channel,
        purpose,
        status,
        createdAt,
        receiptNumber: receipt?.receiptNumber ?? null,
        evidenceDigest: receipt?.evidenceDigest ?? null,
      })
    ),
  };
  downloadJsonFile(
    `charitychain-donor-statement-${new Date().toISOString().slice(0, 10)}.json`,
    statement
  );
}

export function DonationHistoryPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [sortColumn, setSortColumn] = useState<SortColumn>('date');
  const [sortDirection, setSortDirection] = useState<SortDirection>('descending');
  const [sortAnnouncement, setSortAnnouncement] = useState('');
  const [secretTarget, setSecretTarget] = useState<DonationHistoryItem | null>(null);
  const [action, setAction] = useState<DonationActionState>({
    id: null,
    message: null,
    error: null,
  });

  const debouncedQuery = useDebounce(query, 150).trim().toLowerCase();

  const donationsQuery = useQuery<DonationHistoryResponse>({
    queryKey: ['donor-donations-history', page, statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (statusFilter !== 'ALL') {
        params.set('status', statusFilter);
      }
      return (await moneyDonationsApi.listMine(`?${params.toString()}`)) as DonationHistoryResponse;
    },
    refetchOnWindowFocus: true,
    refetchInterval: (q) => {
      const items = q.state.data?.items ?? [];
      return items.some((item) => PENDING_STATUSES.has(item.status)) ? 15_000 : false;
    },
  });

  const sourceRows = useMemo(
    () => donationsQuery.data?.items ?? [],
    [donationsQuery.data]
  );

  const filteredRows = useMemo(() => {
    const matching = sourceRows.filter((item) => {
      if (!debouncedQuery) return true;
      return `${item.trackingId ?? ''} ${item.purposeReference ?? ''} ${item.channel ?? ''} ${item.purpose ?? ''} ${item.status ?? ''} ${item.amount ?? ''} ${item.receipt?.receiptNumber ?? ''} ${new Date(item.createdAt).toLocaleDateString()}`
        .toLowerCase()
        .includes(debouncedQuery);
    });

    const factor = sortDirection === 'ascending' ? 1 : -1;
    return [...matching].sort((a, b) => {
      if (sortColumn === 'amount') {
        return factor * (Number(a.amount) - Number(b.amount));
      }
      if (sortColumn === 'status') {
        return factor * textCollator.compare(a.status, b.status);
      }
      return factor * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    });
  }, [sourceRows, debouncedQuery, sortColumn, sortDirection]);

  const totalCount = donationsQuery.data?.total ?? sourceRows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const handleSort = (column: SortColumn, label: string) => {
    const nextDirection: SortDirection =
      sortColumn === column && sortDirection === 'ascending' ? 'descending' : 'ascending';
    setSortColumn(column);
    setSortDirection(nextDirection);
    setSortAnnouncement(`Sorted by ${label}, ${nextDirection}, ${filteredRows.length} rows`);
  };

  const renderSortIcon = (column: SortColumn) => {
    if (sortColumn !== column) {
      return <ArrowUpDown size={13} aria-hidden="true" />;
    }
    return sortDirection === 'ascending' ? (
      <ArrowUp size={13} aria-hidden="true" />
    ) : (
      <ArrowDown size={13} aria-hidden="true" />
    );
  };

  const download = async (item: DonationHistoryItem) => {
    setAction({ id: item.id, message: null, error: null });
    try {
      const { receipt } = await moneyDonationsApi.receipt(item.id);
      downloadJsonFile(`${receipt.receiptNumber}.json`, receipt);
      setAction({
        id: null,
        message: `Receipt ${receipt.receiptNumber} downloaded.`,
        error: null,
      });
    } catch (error: unknown) {
      setAction({
        id: null,
        message: null,
        error: getErrorMessage(error, 'Unable to download receipt.'),
      });
    }
  };

  const verify = async (item: DonationHistoryItem) => {
    setAction({ id: item.id, message: null, error: null });
    try {
      const { verification } = await moneyDonationsApi.verifyReceipt(item.id);
      setAction({
        id: null,
        message: verification.valid
          ? `Receipt ${verification.receiptNumber} is valid and matches its immutable evidence digest.`
          : `Receipt ${verification.receiptNumber} is voided or its evidence does not match.`,
        error: verification.valid ? null : 'Receipt verification failed.',
      });
    } catch (error: unknown) {
      setAction({
        id: null,
        message: null,
        error: getErrorMessage(error, 'Unable to verify receipt.'),
      });
    }
  };

  const handleStatusChange = (nextStatus: StatusFilter) => {
    setStatusFilter(nextStatus);
    setPage(1);
  };

  return (
    <main className="portal-page donor-page access-workspace donation-history-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Donation history &amp; receipts</p>
          <h1>Your contribution record.</h1>
          <p className="cc-policy-lead">
            Review every money contribution, its live payment state, private tracking ID, and cryptographic receipt issued after reconciliation.
          </p>
        </div>

        <div className="cc-donor-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() =>
              void queryClient.invalidateQueries({ queryKey: ['donor-donations-history'] })
            }
            disabled={donationsQuery.isFetching}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{donationsQuery.isFetching ? 'Syncing…' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => downloadStatement(sourceRows)}
            disabled={sourceRows.length === 0}
          >
            <FileText size={15} strokeWidth={2} aria-hidden="true" />
            <span>Download statement</span>
          </button>

          <Link to="/donor/donate" className="cc-btn cc-btn--primary cc-btn--sm">
            <HandHeart size={15} strokeWidth={2} aria-hidden="true" />
            <span>Donate money</span>
          </Link>
        </div>
      </header>

      {(action.message || action.error || donationsQuery.isError) && (
        <div
          role={action.error || donationsQuery.isError ? 'alert' : 'status'}
          className={`cc-notice ${
            action.error || donationsQuery.isError ? 'cc-notice--danger' : 'cc-notice--success'
          } cc-access-banner`}
        >
          {action.error || donationsQuery.isError ? (
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          )}
          <p>
            {action.error ??
              (donationsQuery.isError
                ? getErrorMessage(donationsQuery.error, 'Unable to load donations.')
                : action.message)}
          </p>
          {(action.message || action.error) && (
            <button
              type="button"
              className="cc-icon-btn cc-access-banner__close"
              aria-label="Dismiss notice"
              onClick={() => setAction({ id: null, message: null, error: null })}
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <section className="cc-access-panel" aria-label="Donation records">
        <div className="cc-access-toolbar">
          <div className="cc-access-search">
            <Search size={16} strokeWidth={2} aria-hidden="true" />
            <input
              id="donor-history-search"
              type="search"
              aria-label="Search donations"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter by tracking ID, receipt, method, purpose, or amount…"
            />
          </div>

          <div className="cc-filter-pills" role="group" aria-label="Filter by payment status">
            {STATUS_FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                className={`cc-chip${statusFilter === filter.value ? ' is-selected' : ''}`}
                aria-pressed={statusFilter === filter.value}
                onClick={() => handleStatusChange(filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>

        <p className="cc-sr-only" role="status">
          {sortAnnouncement}
        </p>

        {donationsQuery.isLoading ? (
          <p className="cc-registry-muted" role="status">
            Loading contribution records…
          </p>
        ) : filteredRows.length === 0 ? (
          <div className="cc-empty">
            <span className="cc-empty__icon" aria-hidden="true">
              <Receipt size={24} strokeWidth={1.6} />
            </span>
            <p className="cc-empty__title">
              {sourceRows.length === 0 && statusFilter === 'ALL'
                ? 'No money donations yet'
                : 'No donations match the current filters'}
            </p>
            <p className="cc-empty__hint">
              {sourceRows.length === 0 && statusFilter === 'ALL'
                ? 'When you initiate an M-Pesa STK Push or Paybill donation, its private tracking ID and verified receipt will appear here.'
                : 'Clear your search text or switch the status filter to inspect other records.'}
            </p>
            {sourceRows.length === 0 && statusFilter === 'ALL' ? (
              <Link to="/donor/donate" className="cc-btn cc-btn--primary cc-btn--sm">
                Make your first contribution
              </Link>
            ) : (
              <button
                type="button"
                className="cc-btn cc-btn--secondary cc-btn--sm"
                onClick={() => {
                  setQuery('');
                  setStatusFilter('ALL');
                  setPage(1);
                }}
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="donor-history-caption"
              className="cc-responsive-table-wrap cc-donor-table-wrap"
            >
              <table className="cc-responsive-table cc-donor-history-table">
                <caption id="donor-history-caption" className="cc-sr-only">
                  Donor contribution history
                </caption>
                <thead>
                  <tr>
                    <th
                      scope="col"
                      aria-sort={sortColumn === 'date' ? sortDirection : undefined}
                    >
                      <button
                        type="button"
                        className="cc-sort-btn"
                        onClick={() => handleSort('date', 'Date')}
                      >
                        <span>Date</span>
                        {renderSortIcon('date')}
                      </button>
                    </th>
                    <th
                      scope="col"
                      aria-sort={sortColumn === 'amount' ? sortDirection : undefined}
                    >
                      <button
                        type="button"
                        className="cc-sort-btn"
                        onClick={() => handleSort('amount', 'Amount')}
                      >
                        <span>Amount</span>
                        {renderSortIcon('amount')}
                      </button>
                    </th>
                    <th scope="col">Payment method</th>
                    <th scope="col">Purpose</th>
                    <th
                      scope="col"
                      aria-sort={sortColumn === 'status' ? sortDirection : undefined}
                    >
                      <button
                        type="button"
                        className="cc-sort-btn"
                        onClick={() => handleSort('status', 'Status')}
                      >
                        <span>Status</span>
                        {renderSortIcon('status')}
                      </button>
                    </th>
                    <th scope="col">Tracking ID</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((item) => {
                    const isBusy = action.id === item.id;
                    return (
                      <tr key={item.id}>
                        <th scope="row">
                          <time dateTime={item.createdAt}>
                            {new Date(item.createdAt).toLocaleDateString()}
                          </time>
                        </th>
                        <td>
                          <strong>
                            {item.currency ?? 'KES'} {Number(item.amount).toLocaleString()}
                          </strong>
                        </td>
                        <td>{item.channel.replaceAll('_', ' ')}</td>
                        <td>{item.purpose.replaceAll('_', ' ')}</td>
                        <td>
                          <DonationStatus status={item.status} />
                        </td>
                        <td>
                          <code className="cc-code-tag">{item.trackingId}</code>
                        </td>
                        <td>
                          <div className="cc-donor-row-actions">
                            <Link
                              to={`/donor/donations/${item.id}`}
                              className="cc-btn cc-btn--secondary cc-btn--sm"
                            >
                              Details
                            </Link>
                            <button
                              type="button"
                              className="cc-btn cc-btn--secondary cc-btn--sm"
                              aria-label={`Get new verification secret for ${item.trackingId}`}
                              onClick={() => setSecretTarget(item)}
                            >
                              <Key size={14} aria-hidden="true" />
                              <span>New secret</span>
                            </button>
                            {item.receipt ? (
                              <>
                                <button
                                  type="button"
                                  className="cc-btn cc-btn--secondary cc-btn--sm"
                                  disabled={isBusy}
                                  onClick={() => void download(item)}
                                >
                                  <Download size={14} aria-hidden="true" />
                                  <span>Download</span>
                                </button>
                                <button
                                  type="button"
                                  className="cc-btn cc-btn--secondary cc-btn--sm"
                                  disabled={isBusy}
                                  onClick={() => void verify(item)}
                                >
                                  <ShieldCheck size={14} aria-hidden="true" />
                                  <span>Verify</span>
                                </button>
                                <Link
                                  to={`/trace?receipt=${encodeURIComponent(item.receipt.receiptNumber)}`}
                                  className="cc-btn cc-btn--ghost cc-btn--sm"
                                >
                                  <span>Trace</span>
                                  <ExternalLink size={13} aria-hidden="true" />
                                </Link>
                              </>
                            ) : (
                              <span className="cc-donor-row-muted">
                                {item.status === 'FAILED' || item.status === 'REVERSED'
                                  ? 'No receipt'
                                  : 'Receipt pending'}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <nav className="cc-pagination" aria-label="Donation history pages">
                <span className="cc-pagination__meta">
                  Page {page} of {totalPages} · {totalCount} records
                </span>
                <div className="cc-pagination__controls">
                  <button
                    type="button"
                    className="cc-btn cc-btn--secondary cc-btn--sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="cc-btn cc-btn--secondary cc-btn--sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </button>
                </div>
              </nav>
            )}
          </>
        )}
      </section>

      {secretTarget && (
        <VerificationSecretDialog
          key={secretTarget.id}
          donation={secretTarget}
          onClose={() => setSecretTarget(null)}
        />
      )}
    </main>
  );
}
