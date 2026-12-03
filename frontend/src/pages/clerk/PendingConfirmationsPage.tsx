import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Pagination } from '../../components/common/Pagination';
import { usePermissions } from '../../features/authorization/hooks/usePermissions';
import { useClerkOverview } from '../../features/clerk/hooks/useClerkOverview';
import { inventoryApi } from '../../features/inventory/services/inventory.api';
import { getErrorMessage } from '../../services/errorMapper';

interface PendingPhysicalDonation {
  id: string;
  donorName: string;
  kind: string;
  status: string;
  createdAt: string;
  recordedByMe?: boolean;
  lines: { id: string }[];
}

interface DonationPage {
  items?: PendingPhysicalDonation[];
  total?: number;
}

const PAGE_SIZE = 15;

const TABS = [
  { status: 'AWAITING_DONOR_CONFIRMATION', label: 'Awaiting donor', empty: 'No receipts are waiting for a donor to confirm.' },
  { status: 'CONFIRMED', label: 'Ready to inspect', empty: 'No confirmed receipts are waiting for inspection.' },
  { status: 'DEPOSIT_PENDING', label: 'Cash deposits', empty: 'No confirmed cash is waiting for a deposit.' },
] as const;

type TabStatus = (typeof TABS)[number]['status'];

export function PendingConfirmationsPage() {
  const { hasPermission } = usePermissions();
  const { overview } = useClerkOverview();
  const [tab, setTab] = useState<TabStatus>('AWAITING_DONOR_CONFIRMATION');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<PendingPhysicalDonation[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedKey, setResolvedKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const canInspect = hasPermission('physical-donation:inspect');

  const requestKey = `${tab}:${debounced}:${page}`;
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
      .physicalDonations({ status: tab, search: debounced, page, pageSize: PAGE_SIZE })
      .then((response) => {
        if (cancelled) return;
        const result = response as DonationPage;
        setItems(result.items ?? []);
        setTotal(result.total ?? 0);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(getErrorMessage(cause, 'Failed to load pending confirmations.'));
      })
      .finally(() => {
        if (!cancelled) setResolvedKey(requestKey);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, debounced, page, requestKey]);

  const counts: Record<TabStatus, number | undefined> = {
    AWAITING_DONOR_CONFIRMATION: overview?.receipts?.awaitingDonorConfirmation,
    CONFIRMED: overview?.receipts
      ? overview.receipts.readyForInspection + overview.receipts.awaitingAnotherInspector
      : undefined,
    DEPOSIT_PENDING: overview?.receipts?.depositPending,
  };
  const active = TABS.find((entry) => entry.status === tab) ?? TABS[0];

  const renderItem = (donation: PendingPhysicalDonation) => {
    const summary = (
      <>
        <strong>{donation.donorName}</strong>
        <span>
          {donation.kind} · {donation.lines.length} line(s) ·{' '}
          {new Date(donation.createdAt).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        </span>
      </>
    );
    if (tab === 'CONFIRMED' && donation.kind !== 'CASH') {
      if (donation.recordedByMe) {
        return (
          <article key={donation.id} className="workflow-queue__item">
            {summary}
            <small>You recorded this receipt, so another clerk must inspect it.</small>
          </article>
        );
      }
      if (canInspect) {
        return (
          <Link key={donation.id} to={`/clerk/inspect/${donation.id}`}>
            {summary}
            <small>Inspect</small>
          </Link>
        );
      }
    }
    return (
      <article key={donation.id} className="workflow-queue__item">
        {summary}
        <small>{donation.status.replaceAll('_', ' ').toLowerCase()}</small>
      </article>
    );
  };

  return (
    <main className="portal-page clerk-page access-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Donation workflow queue</p>
          <h1>Confirmations and inspection.</h1>
          <p className="cc-policy-lead">
            Track physical receipts through independent donor confirmation, peer inspection, and cash deposit matching.
          </p>
        </div>
      </header>

      <div className="clerk-tabs" role="tablist" aria-label="Receipt stages">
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
        <span className="sr-only">Search by donor name</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by donor name"
        />
      </label>

      {error && <p className="form-error">{error}</p>}
      <section className="workflow-queue" aria-busy={loading}>
        {loading && items.length === 0 ? (
          <p className="loading-state" role="status">Loading…</p>
        ) : items.length === 0 ? (
          <p className="muted">{debounced ? `No receipts match “${debounced}”.` : active.empty}</p>
        ) : (
          items.map(renderItem)
        )}
      </section>
      <Pagination page={page} pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))} onPageChange={setPage} />
    </main>
  );
}
