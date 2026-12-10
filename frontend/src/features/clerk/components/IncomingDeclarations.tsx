import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { getErrorMessage } from '../../../services/errorMapper';
import { physicalDonationsApi } from '../../physicalDonations/services/physicalDonations.api';
import { summarizeDeclaredLines, type PhysicalDeclaration } from '../../physicalDonations/declarations';

const REFRESH_MS = 30_000;

interface DeclarationsPageResponse {
  items?: PhysicalDeclaration[];
  total?: number;
}

function timeAgo(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export interface IncomingDeclarationsProps {
  /** The declaration currently displayed in the read-only viewer. */
  activeId: string | null;
  /** Locks selection while a confirmation or rejection is mid-flight. */
  busy: boolean;
  /** Bump to reload the list after confirming or rejecting a declaration. */
  refreshToken: number;
  onSelect: (declaration: PhysicalDeclaration) => void;
  onLoaded?: (items: PhysicalDeclaration[], tab: 'OPEN' | 'REJECTED', total: number) => void;
}

/** Donors' own declarations waiting for strict read-only verification at the clerk desk. */
export function IncomingDeclarations({
  activeId,
  busy,
  refreshToken,
  onSelect,
  onLoaded,
}: IncomingDeclarationsProps) {
  const [tab, setTab] = useState<'OPEN' | 'REJECTED'>('OPEN');
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [items, setItems] = useState<PhysicalDeclaration[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const [resolvedKey, setResolvedKey] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const requestKey = `${tab}:${debounced}:${refreshToken}:${reloads}`;
  const loading = resolvedKey !== requestKey;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) setReloads((count) => count + 1);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    physicalDonationsApi
      .declarations({ search: debounced, status: tab, page: 1, pageSize: 20 })
      .then((response) => {
        if (cancelled) return;
        const result = response as DeclarationsPageResponse;
        const loadedItems = result.items ?? [];
        const loadedTotal = result.total ?? 0;
        setItems(loadedItems);
        setTotal(loadedTotal);
        setNow(Date.now());
        setError(null);
        onLoaded?.(loadedItems, tab, loadedTotal);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(getErrorMessage(cause, 'Could not load donor declarations.'));
      })
      .finally(() => {
        if (!cancelled) setResolvedKey(requestKey);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, onLoaded, requestKey, tab]);

  return (
    <aside className="receive-incoming" aria-labelledby="incoming-heading">
      <div className="receive-incoming__head">
        <h2 id="incoming-heading">
          Donor pledges
          {total > 0 && <span className="clerk-tab__count">{total}</span>}
        </h2>
        <button
          type="button"
          className="receive-icon-button"
          aria-label="Refresh donor pledges"
          onClick={() => setReloads((count) => count + 1)}
          disabled={loading}
        >
          <RefreshCw size={16} aria-hidden="true" className={loading ? 'is-spinning' : undefined} />
        </button>
      </div>

      <div className="receive-incoming__tabs" role="tablist" aria-label="Pledge status">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'OPEN'}
          className={`receive-incoming__tab${tab === 'OPEN' ? ' is-active' : ''}`}
          onClick={() => setTab('OPEN')}
        >
          Pending drop-offs
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'REJECTED'}
          className={`receive-incoming__tab${tab === 'REJECTED' ? ' is-active' : ''}`}
          onClick={() => setTab('REJECTED')}
        >
          Rejected (Admin)
        </button>
      </div>

      <p className="muted receive-incoming__hint">
        {tab === 'OPEN'
          ? 'Pledges submitted by donors in their portal. Read-only — confirm if items align or reject with a reason.'
          : 'Rejected pledges escalated to the Admin Dashboard (read-only audit record).'}
      </p>

      <label className="clerk-search">
        <span className="sr-only">Search donor pledges</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by donor name or DEC- code"
        />
      </label>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <ul className="receive-incoming__list" aria-busy={loading}>
        {loading && items.length === 0 ? (
          <li className="muted" role="status">
            Loading…
          </li>
        ) : items.length === 0 ? (
          <li className="muted">
            {debounced
              ? `Nothing matches “${debounced}”.`
              : tab === 'OPEN'
                ? 'No donors have pending drop-off pledges right now.'
                : 'No pledges have been rejected yet.'}
          </li>
        ) : (
          items.map((declaration) => {
            const active = declaration.id === activeId;
            return (
              <li key={declaration.id} className={active ? 'is-active' : undefined}>
                <div>
                  <strong>{declaration.donorName}</strong>
                  <span>
                    <code className="cc-code-tag">{declaration.referenceCode}</code> ·{' '}
                    {summarizeDeclaredLines(declaration.lines)} ·{' '}
                    {timeAgo(declaration.rejectedAt ?? declaration.createdAt, now)}
                  </span>
                  {tab === 'REJECTED' && declaration.rejectionReason && (
                    <small className="receive-incoming__reason">
                      Reason: {declaration.rejectionReason}
                    </small>
                  )}
                </div>
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  aria-label={`${tab === 'OPEN' ? 'Review' : 'View'} pledge ${declaration.referenceCode} from ${declaration.donorName}`}
                  disabled={busy || active}
                  onClick={() => onSelect(declaration)}
                >
                  {active ? 'Viewing' : tab === 'OPEN' ? 'Review' : 'View'}
                </button>
              </li>
            );
          })
        )}
      </ul>
    </aside>
  );
}
