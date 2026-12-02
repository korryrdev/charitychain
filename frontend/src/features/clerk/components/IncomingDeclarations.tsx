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
  /** The declaration currently being verified, so its row can show as in progress. */
  activeId: string | null;
  /** Locks the Verify buttons while a receipt is mid-send, so two flows cannot overlap. */
  busy: boolean;
  /** Bump to reload the list, e.g. after a declaration has been verified. */
  refreshToken: number;
  onVerify: (declaration: PhysicalDeclaration) => void;
}

/** Donors' own lists of what they plan to hand over, waiting for a clerk to count and verify. */
export function IncomingDeclarations({ activeId, busy, refreshToken, onVerify }: IncomingDeclarationsProps) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [items, setItems] = useState<PhysicalDeclaration[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const [resolvedKey, setResolvedKey] = useState('');
  const [now, setNow] = useState(() => Date.now());

  const requestKey = `${debounced}:${refreshToken}:${reloads}`;
  const loading = resolvedKey !== requestKey;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Keep the desk's list fresh without a manual reload, but not while the tab is in the background.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) setReloads((count) => count + 1);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    physicalDonationsApi
      .declarations({ search: debounced, page: 1, pageSize: 20 })
      .then((response) => {
        if (cancelled) return;
        const result = response as DeclarationsPageResponse;
        setItems(result.items ?? []);
        setTotal(result.total ?? 0);
        setNow(Date.now());
        setError(null);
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
  }, [debounced, requestKey]);

  return (
    <aside className="receive-incoming" aria-labelledby="incoming-heading">
      <div className="receive-incoming__head">
        <h2 id="incoming-heading">
          Incoming from donors
          {total > 0 && <span className="clerk-tab__count">{total}</span>}
        </h2>
        <button
          type="button"
          className="receive-icon-button"
          aria-label="Refresh incoming declarations"
          onClick={() => setReloads((count) => count + 1)}
          disabled={loading}
        >
          <RefreshCw size={16} aria-hidden="true" className={loading ? 'is-spinning' : undefined} />
        </button>
      </div>
      <p className="muted receive-incoming__hint">
        Donors who listed what they&rsquo;re bringing. Verify one to count it against their list.
      </p>
      <label className="clerk-search">
        <span className="sr-only">Search incoming declarations</span>
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by name or DEC- code"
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
            {debounced ? `Nothing matches “${debounced}”.` : 'No donors have declared anything yet.'}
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
                    {summarizeDeclaredLines(declaration.lines)} · {timeAgo(declaration.createdAt, now)}
                  </span>
                </div>
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  aria-label={`Verify declaration ${declaration.referenceCode} from ${declaration.donorName}`}
                  disabled={busy || active}
                  onClick={() => onVerify(declaration)}
                >
                  {active ? 'Verifying' : 'Verify'}
                </button>
              </li>
            );
          })
        )}
      </ul>
    </aside>
  );
}
