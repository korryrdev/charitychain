import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClerkLiveStatusBar } from '../../features/clerk/components/ClerkLiveStatusBar';
import {
  clerkOverviewApi,
  type ClerkOverview,
} from '../../features/clerk/services/clerkOverview.api';
import { inventoryApi } from '../../features/inventory/services/inventory.api';
import { getErrorMessage } from '../../services/errorMapper';

interface RejectedDonationLine {
  quantity: number;
  unit: string;
  itemName: string;
}

interface RejectedPhysicalDonation {
  id: string;
  donorName: string;
  kind: string;
  rejectedAt?: string | null;
  lines: RejectedDonationLine[];
}

interface RejectedDonationsResponse {
  items?: RejectedPhysicalDonation[];
}

export function RejectedTransactionsPage() {
  const [records, setRecords] = useState<RejectedPhysicalDonation[]>([]);
  const [overview, setOverview] = useState<ClerkOverview | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [resolvedKey, setResolvedKey] = useState(-1);

  const loading = resolvedKey !== reloadKey;
  const refreshRecords = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let cancelled = false;
    const listPromise = inventoryApi
      .physicalDonations({ status: 'REJECTED', pageSize: 100 })
      .then((result) => {
        if (cancelled) return;
        const payload = result as RejectedDonationsResponse;
        setRecords(payload.items ?? []);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(getErrorMessage(cause, 'Failed to load rejected receipts.'));
      });
    const overviewPromise = clerkOverviewApi
      .overview()
      .then((data) => {
        if (!cancelled) setOverview(data);
      })
      .catch(() => {
        if (!cancelled) setOverview(null);
      });
    void Promise.allSettled([listPromise, overviewPromise]).finally(() => {
      if (!cancelled) setResolvedKey(reloadKey);
    });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter(
      (donation) =>
        donation.donorName.toLowerCase().includes(q) ||
        donation.kind.toLowerCase().includes(q) ||
        donation.lines.some((line) => line.itemName.toLowerCase().includes(q))
    );
  }, [records, search]);

  return (
    <main className="portal-page clerk-page access-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Rejected receipts</p>
          <h1>Correct by re-entering, never by overwriting.</h1>
          <p className="cc-policy-lead">
            Donor-rejected records remain in the immutable audit history. If the physical handover
            still needs to be recorded, start a fresh receipt with the verified details.
          </p>
        </div>
      </header>

      <ClerkLiveStatusBar
        summary={
          overview?.receipts
            ? `${records.length} rejected receipt${records.length === 1 ? '' : 's'} · ${overview.receipts.rejectedRecently} in last ${overview.thresholds.rejectedWindowDays} days`
            : loading
              ? 'Syncing rejected records…'
              : `${records.length} rejected physical receipt${records.length === 1 ? '' : 's'}`
        }
        blockchain={overview?.blockchain}
        syncing={loading}
        onRefresh={refreshRecords}
        refreshLabel="Refresh records"
      />

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {records.length > 0 && (
        <label className="clerk-search clerk-rejected-search">
          <span className="sr-only">Search rejected receipts</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Filter rejected receipts by donor or item"
          />
        </label>
      )}

      {loading && records.length === 0 ? (
        <p className="loading-state" role="status">
          Loading rejected receipts…
        </p>
      ) : filteredItems.length ? (
        <div className="rejected-list" aria-busy={loading}>
          {filteredItems.map((donation) => (
            <article key={donation.id}>
              <strong>{donation.donorName}</strong>
              <span>
                {donation.kind} ·{' '}
                {donation.lines
                  .map((line) => `${line.quantity} ${line.unit} ${line.itemName}`)
                  .join(', ')}
              </span>
              <div className="rejected-list__meta">
                <small>
                  Rejected{' '}
                  {donation.rejectedAt ? new Date(donation.rejectedAt).toLocaleString('en-KE') : ''}
                </small>
                <Link to="/clerk/receive" className="text-button">
                  Re-enter receipt
                </Link>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="clerk-empty-card">
          <p className="muted">
            {search.trim()
              ? `No rejected physical receipts match “${search.trim()}”.`
              : 'No rejected physical receipts are currently recorded.'}
          </p>
          <p className="clerk-empty-hint">
            Any donor-rejected confirmation stays preserved here cleanly without altering audit history.{' '}
            <Link to="/clerk/receive">Receive donation</Link> ·{' '}
            <Link to="/clerk/confirmations">Pending confirmations</Link>
          </p>
        </div>
      )}
    </main>
  );
}
