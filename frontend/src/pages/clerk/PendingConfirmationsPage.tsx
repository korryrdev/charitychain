import { Link } from 'react-router-dom';
import { useCallback, useEffect, useState } from 'react';
import { Pagination } from '../../components/common/Pagination';
import { usePermissions } from '../../features/authorization/hooks/usePermissions';
import { useClerkOverview } from '../../features/clerk/hooks/useClerkOverview';
import { notifyClerkTasksChanged } from '../../features/clerk/hooks/useClerkTaskBadges';
import { inventoryApi } from '../../features/inventory/services/inventory.api';
import { getErrorMessage } from '../../services/errorMapper';

interface PendingDonationLine {
  id: string;
  lineType?: string;
  itemName?: string;
  quantity?: number;
  unit?: string;
  declaredValue?: string | null;
}

interface PendingPhysicalDonation {
  id: string;
  donorName: string;
  kind: string;
  status: string;
  createdAt: string;
  recordedByMe?: boolean;
  lines: PendingDonationLine[];
}

interface DonationPage {
  items?: PendingPhysicalDonation[];
  total?: number;
}

const PAGE_SIZE = 15;

const TABS = [
  { status: 'AWAITING_DONOR_CONFIRMATION', label: 'Awaiting confirmation', empty: 'No receipts are waiting for confirmation.' },
  { status: 'CONFIRMED', label: 'Ready to inspect', empty: 'No confirmed receipts are waiting for inspection.' },
  { status: 'DEPOSIT_PENDING', label: 'Cash deposits', empty: 'No confirmed cash is waiting for a deposit.' },
] as const;

type TabStatus = (typeof TABS)[number]['status'];

export function PendingConfirmationsPage() {
  const { hasPermission } = usePermissions();
  const { overview, refresh: refreshOverview } = useClerkOverview();
  const [tab, setTab] = useState<TabStatus>('AWAITING_DONOR_CONFIRMATION');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [items, setItems] = useState<PendingPhysicalDonation[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedKey, setResolvedKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const canInspect = hasPermission('physical-donation:inspect');
  const canConfirm = hasPermission('confirmation:manage');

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

  const handleDecision = useCallback(
    async (donation: PendingPhysicalDonation, decision: 'YES' | 'NO') => {
      setDecidingId(donation.id);
      setMessage(null);
      try {
        const result = (await inventoryApi.decideDonorConfirmation(donation.id, decision)) as
          | { batches?: unknown[] }
          | undefined;
        const stocked = (result?.batches?.length ?? 0) > 0;
        setFailed(false);
        setMessage(
          decision === 'YES'
            ? stocked
              ? `Receipt from ${donation.donorName} confirmed and added to inventory.`
              : donation.kind === 'CASH'
                ? `Receipt from ${donation.donorName} confirmed and moved to Cash deposits.`
                : `Receipt from ${donation.donorName} confirmed and moved to Ready to inspect.`
            : `Receipt from ${donation.donorName} was rejected.`
        );
        setReloadKey((key) => key + 1);
        void refreshOverview?.();
        notifyClerkTasksChanged();
      } catch (cause: unknown) {
        setFailed(true);
        setMessage(getErrorMessage(cause, 'Failed to update confirmation status.'));
      } finally {
        setDecidingId(null);
      }
    },
    [refreshOverview]
  );

  const counts: Record<TabStatus, number | undefined> = {
    AWAITING_DONOR_CONFIRMATION: overview?.receipts?.awaitingDonorConfirmation,
    CONFIRMED: overview?.receipts
      ? overview.receipts.readyForInspection + overview.receipts.awaitingAnotherInspector
      : undefined,
    DEPOSIT_PENDING: overview?.receipts?.depositPending,
  };
  const active = TABS.find((entry) => entry.status === tab) ?? TABS[0];

  const renderItem = (donation: PendingPhysicalDonation) => {
    const lineSummary = donation.lines
      .filter((line) => line.itemName)
      .map((line) =>
        line.lineType === 'CASH' && line.declaredValue
          ? `KES ${Number(line.declaredValue).toLocaleString()} cash`
          : `${line.quantity ?? ''} ${line.unit ?? ''} ${line.itemName}`.trim()
      )
      .join(', ');

    const summary = (
      <>
        <strong>{donation.donorName}</strong>
        <span>
          {donation.kind} · {donation.lines.length} line(s)
          {lineSummary ? ` (${lineSummary})` : ''} ·{' '}
          {new Date(donation.createdAt).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        </span>
      </>
    );

    if (tab === 'AWAITING_DONOR_CONFIRMATION') {
      const busy = decidingId === donation.id;
      return (
        <article key={donation.id} className="workflow-queue__item">
          <div>{summary}</div>
          {canConfirm ? (
            <div className="receive-actions">
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => void handleDecision(donation, 'YES')}
              >
                {busy ? 'Saving…' : 'Confirm receipt'}
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => void handleDecision(donation, 'NO')}
              >
                Reject
              </button>
            </div>
          ) : (
            <small>{donation.status.replaceAll('_', ' ').toLowerCase()}</small>
          )}
        </article>
      );
    }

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
            Confirm physical receipts directly from the clerk desk, then complete peer inspection or cash deposit matching.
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

      {message && (
        <p className="clerk-message" role={failed ? 'alert' : 'status'}>
          {message}
        </p>
      )}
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
