import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pagination } from '../../components/common/Pagination';
import { usePermissions } from '../../features/authorization/hooks/usePermissions';
import { ClerkLiveStatusBar } from '../../features/clerk/components/ClerkLiveStatusBar';
import { useClerkOverview } from '../../features/clerk/hooks/useClerkOverview';
import { notifyClerkTasksChanged } from '../../features/clerk/hooks/useClerkTaskBadges';
import { inventoryApi } from '../../features/inventory/services/inventory.api';
import { getErrorMessage } from '../../services/errorMapper';

interface CollectionLine {
  id: string;
  quantity: number;
  unit: string;
  itemName: string;
}

interface GoodsCollection {
  id: string;
  reference: string;
  status: string;
  studentName?: string | null;
  registrationNumber?: string | null;
  confirmedAt?: string | null;
  reservedAt?: string | null;
  releasedAt?: string | null;
  lines: CollectionLine[];
}

interface QueuePage {
  items?: GoodsCollection[];
  total?: number;
}

const PAGE_SIZE = 12;

const TABS = [
  { status: 'CONFIRMED', label: 'Ready to release', empty: 'No student-confirmed collections are waiting to be released.' },
  { status: 'PENDING_CONFIRMATION', label: 'Awaiting student', empty: 'No collections are waiting for a student to confirm.' },
  { status: 'RELEASED', label: 'Released', empty: 'No collections have been released yet.' },
] as const;

type TabStatus = (typeof TABS)[number]['status'];

const stamp = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';

export function StudentCollectionPage() {
  const { hasPermission } = usePermissions();
  const { overview, refresh: refreshOverview } = useClerkOverview();
  const [tab, setTab] = useState<TabStatus>('CONFIRMED');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<GoodsCollection[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedKey, setResolvedKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [releasing, setReleasing] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const canRelease = hasPermission('goods-collection:release');

  const requestKey = `${tab}:${debounced}:${page}:${reloadKey}`;
  const loading = resolvedKey !== requestKey;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    inventoryApi
      .collectionQueue({ status: tab, search: debounced, page, pageSize: PAGE_SIZE })
      .then((response) => {
        if (cancelled) return;
        const result = response as QueuePage;
        setItems(result.items ?? []);
        setTotal(result.total ?? 0);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(getErrorMessage(cause, 'Failed to load collections.'));
      })
      .finally(() => {
        if (!cancelled) setResolvedKey(requestKey);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, debounced, page, requestKey]);

  const release = useCallback(
    async (collection: GoodsCollection) => {
      setReleasing(collection.id);
      setMessage(null);
      try {
        await inventoryApi.releaseCollection(collection.id);
        setFailed(false);
        setMessage(`${collection.reference}: goods have been released and recorded.`);
        setReloadKey((key) => key + 1);
        void refreshOverview();
        notifyClerkTasksChanged();
      } catch (cause: unknown) {
        setFailed(true);
        setMessage(getErrorMessage(cause, 'Failed to release goods.'));
      } finally {
        setReleasing(null);
      }
    },
    [refreshOverview]
  );

  const counts: Record<TabStatus, number | undefined> = {
    CONFIRMED: overview?.collections?.awaitingRelease,
    PENDING_CONFIRMATION: overview?.collections?.awaitingStudentConfirmation,
    RELEASED: undefined,
  };
  const active = TABS.find((entry) => entry.status === tab) ?? TABS[0];
  const refreshCollections = useCallback(() => {
    setReloadKey((key) => key + 1);
    void refreshOverview();
  }, [refreshOverview]);

  return (
    <main className="portal-page clerk-page access-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Student collection</p>
          <h1>Release only after student confirmation.</h1>
          <p className="cc-policy-lead">
            Hand over reserved essentials only after the student independently confirms the desk selection.
          </p>
        </div>
      </header>

      <ClerkLiveStatusBar
        summary={
          overview?.collections
            ? `${overview.collections.awaitingRelease} ready to release · ${overview.collections.awaitingStudentConfirmation} awaiting student · ${overview.collections.releasedToday} released today`
            : loading
              ? 'Syncing collection queue…'
              : `${total} collection${total === 1 ? '' : 's'} in this stage`
        }
        blockchain={overview?.blockchain}
        syncing={loading}
        onRefresh={refreshCollections}
        refreshLabel="Refresh queue"
      />

      <div className="clerk-tabs" role="tablist" aria-label="Collection stages">
        {TABS.map((entry) => (
          <button
            key={entry.status}
            type="button"
            role="tab"
            aria-selected={tab === entry.status}
            className={tab === entry.status ? 'is-active' : ''}
            onClick={() => {
              setTab(entry.status);
              setPage(1);
            }}
          >
            {entry.label}
            {counts[entry.status] !== undefined && <span className="clerk-tab__count">{counts[entry.status]}</span>}
          </button>
        ))}
      </div>

      <label className="clerk-search">
        <span className="sr-only">Search collections</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by reference, student or registration number"
        />
      </label>

      {message && (
        <p className="clerk-message" role={failed ? 'alert' : 'status'}>
          {message}
        </p>
      )}
      {error && <p className="form-error">{error}</p>}

      <div className="collection-queue" aria-busy={loading}>
        {loading && items.length === 0 ? (
          <p className="loading-state" role="status">Loading…</p>
        ) : items.length === 0 ? (
          <div className="clerk-empty-card">
            <p className="muted">{debounced ? `No collections match “${debounced}”.` : active.empty}</p>
            <p className="clerk-empty-hint">
              Available inventory reserves automatically when a student submits a collection request.{' '}
              <Link to="/clerk/inventory">Check available stock</Link>
            </p>
          </div>
        ) : (
          items.map((collection) => (
            <article key={collection.id}>
              <strong>{collection.reference}</strong>
              <span>
                {collection.studentName ?? 'Student'}
                {collection.registrationNumber ? ` · ${collection.registrationNumber}` : ''}
              </span>
              <ul>
                {collection.lines.map((line) => (
                  <li key={line.id}>
                    {line.quantity} {line.unit} {line.itemName}
                  </li>
                ))}
              </ul>
              <small className="muted">
                {collection.status === 'RELEASED'
                  ? `Released ${stamp(collection.releasedAt)}`
                  : collection.status === 'CONFIRMED'
                    ? `Confirmed by the student ${stamp(collection.confirmedAt)}`
                    : `Reserved ${stamp(collection.reservedAt)}, waiting for the student`}
              </small>
              {collection.status === 'CONFIRMED' && canRelease && (
                <div>
                  <button
                    type="button"
                    className="cc-btn cc-btn--primary"
                    disabled={releasing === collection.id}
                    onClick={() => void release(collection)}
                  >
                    {releasing === collection.id ? 'Releasing…' : 'Release confirmed goods'}
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </div>
      <Pagination page={page} pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))} onPageChange={setPage} />
      <p className="receive-blockchain-note">
        Every confirmed handover writes an immutable stock issue and audit-chain entry for end-of-day PeriodAnchor notarization.
      </p>
    </main>
  );
}
