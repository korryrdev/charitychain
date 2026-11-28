import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useLocation, useNavigate, type NavigateFunction } from 'react-router-dom';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CircleHelp,
  Compass,
  CornerDownLeft,
  History,
  Receipt,
  Search,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { PortalSession } from '@/types';
import { searchEverything } from '../../features/help/helpData';
import { authStore } from '../../store/auth.store';
import { Highlight } from '../ui/Highlight';
import { Kbd } from '../ui/Kbd';

export const OPEN_SEARCH_EVENT = 'cc:open-search';

const RECENT_KEY = 'cc.recentSearches';
const SHORTCUT_LABEL =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '') ? '⌘K' : 'Ctrl K';

function readRecent(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.slice(0, 4) : [];
  } catch {
    return [];
  }
}

function writeRecent(term: string) {
  const value = term.trim();
  if (!value) return;
  try {
    const next = [value, ...readRecent().filter((item) => item.toLowerCase() !== value.toLowerCase())].slice(0, 4);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable in private browsing; recents remain optional.
  }
}

function clearStoredRecent() {
  try {
    window.localStorage.removeItem(RECENT_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}

let supportsDisplayTransitionCache: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (supportsDisplayTransitionCache !== undefined) return supportsDisplayTransitionCache;
  if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransitionCache = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransitionCache;
}

function supportsTopLayerExit(): boolean {
  return typeof window !== 'undefined' && Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

function isPointOutsideDialog(event: PointerEvent, dialog: HTMLDialogElement): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

type SearchEntryType = 'tracking' | 'page' | 'faq' | 'guide' | 'issue';
type SearchScope = 'all' | 'pages' | 'faqs' | 'guides';

interface SearchEntry {
  key: string;
  type: SearchEntryType;
  title: string;
  subtitle: string;
  meta?: string;
  run: (nav: NavigateFunction) => void;
}

const TYPE_META: Record<SearchEntryType, { icon: LucideIcon; label: string; tone: string }> = {
  tracking: { icon: Receipt, label: 'Receipt', tone: 'accent' },
  page: { icon: Compass, label: 'Page', tone: 'brand' },
  faq: { icon: CircleHelp, label: 'FAQ', tone: 'info' },
  guide: { icon: BookOpen, label: 'Guide', tone: 'warning' },
  issue: { icon: TriangleAlert, label: 'Help', tone: 'warning' },
};

export function GlobalSearch({ session: propSession = undefined }: { session?: PortalSession | null }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const headingId = useId();
  const listId = useId();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const [storeSession, setStoreSession] = useState(() => authStore.get().session);

  useEffect(() => authStore.subscribe((state) => setStoreSession(state.session)), []);

  const finishClose = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.removeAttribute('data-closing');
      if (typeof dialog.close === 'function') {
        if (dialog.open) dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
    setOpen(false);
  }, []);

  const closePalette = useCallback(async () => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open) {
      setOpen(false);
      return;
    }

    if (typeof dialog.showModal === 'function' && !supportsTopLayerExit()) {
      dialog.setAttribute('data-closing', '');
      const animations = typeof dialog.getAnimations === 'function' ? dialog.getAnimations({ subtree: true }) : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((animation) => animation.finished)),
          new Promise((resolve) => window.setTimeout(resolve, 260)),
        ]);
      }
      if (!dialog.hasAttribute('data-closing')) return;
    }

    finishClose();
  }, [finishClose]);

  const openPalette = useCallback(() => {
    setQuery('');
    setScope('all');
    setActive(0);
    setRecent(readRecent());
    setOpen(true);
  }, []);

  const openRef = useRef(false);
  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;

    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }

    inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    const handleNativeCancel = (event: Event) => {
      event.preventDefault();
      void closePalette();
    };

    const handleNativeClose = () => {
      dialog.removeAttribute('data-closing');
      setOpen(false);
    };

    dialog.addEventListener('cancel', handleNativeCancel);
    dialog.addEventListener('close', handleNativeClose);

    // Light-dismiss coordinate fallback for browsers lacking <dialog closedby="any">
    let pressedOutside = false;
    const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target === dialog && isPointOutsideDialog(event, dialog)) {
        pressedOutside = true;
      } else {
        pressedOutside = false;
      }
    };
    const onPointerUp = (event: PointerEvent) => {
      if (pressedOutside && isPointOutsideDialog(event, dialog)) {
        pressedOutside = false;
        void closePalette();
      }
      pressedOutside = false;
    };

    if (!supportsClosedBy) {
      dialog.addEventListener('pointerdown', onPointerDown);
      dialog.addEventListener('pointerup', onPointerUp);
    }

    return () => {
      dialog.removeEventListener('cancel', handleNativeCancel);
      dialog.removeEventListener('close', handleNativeClose);
      if (!supportsClosedBy) {
        dialog.removeEventListener('pointerdown', onPointerDown);
        dialog.removeEventListener('pointerup', onPointerUp);
      }
    };
  }, [closePalette]);

  useEffect(() => {
    const supportsShowModal = typeof HTMLDialogElement !== 'undefined' && typeof HTMLDialogElement.prototype.showModal === 'function';

    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (openRef.current) void closePalette();
        else openPalette();
        return;
      }

      if (!supportsShowModal && event.key === 'Escape' && openRef.current) {
        void closePalette();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener(OPEN_SEARCH_EVENT, openPalette);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener(OPEN_SEARCH_EVENT, openPalette);
    };
  }, [openPalette, closePalette]);

  const activeSession = propSession !== undefined ? propSession : storeSession;
  const trimmed = query.trim();

  const rawResults = useMemo(
    () => searchEverything(query, activeSession, { currentPath: pathname }),
    [query, activeSession, pathname]
  );

  const scopeCounts = useMemo(
    () => ({
      all:
        (rawResults.trackingMatch ? 1 : 0) +
        rawResults.pages.length +
        rawResults.faqs.length +
        rawResults.guides.length +
        rawResults.troubleshooting.length,
      pages: (rawResults.trackingMatch ? 1 : 0) + rawResults.pages.length,
      faqs: rawResults.faqs.length,
      guides: rawResults.guides.length + rawResults.troubleshooting.length,
    }),
    [rawResults]
  );

  const groups = useMemo(() => {
    const toEntry = (type: SearchEntryType, item: Record<string, any>): SearchEntry => {
      if (type === 'tracking') {
        const isTrace = rawResults.receiptKind === 'trace';
        return {
          key: 'tracking',
          type,
          title: isTrace ? `Trace receipt ${item.code}` : `Track receipt ${item.code}`,
          subtitle: isTrace
            ? 'Inspect lot allocations and on-chain verification'
            : 'Open private donation lookup with this ID',
          meta: isTrace ? '/trace' : '/track',
          run: (nav) =>
            isTrace
              ? nav(`/trace/${encodeURIComponent(item.code)}`)
              : nav('/track', { state: { trackingId: item.code } }),
        };
      }
      if (type === 'page') {
        return {
          key: `page-${item.to}`,
          type,
          title: item.label,
          subtitle: item.description,
          meta: item.section ?? item.to,
          run: (nav) => nav(item.to),
        };
      }
      if (type === 'faq') {
        return {
          key: `faq-${item.id}`,
          type,
          title: item.question,
          subtitle: item.answer,
          meta: 'FAQ',
          run: (nav) => nav(`/faq?q=${encodeURIComponent(item.question)}`),
        };
      }
      if (type === 'issue') {
        return {
          key: `issue-${item.id}`,
          type,
          title: item.title,
          subtitle: item.body,
          meta: 'Fix',
          run: (nav) => nav(`/help?q=${encodeURIComponent(item.title)}`),
        };
      }
      return {
        key: `guide-${item.id}`,
        type,
        title: `${item.roleLabel}: ${item.title}`,
        subtitle: item.summary,
        meta: 'Guide',
        run: (nav) => nav(`/help?role=${encodeURIComponent(item.id)}`),
      };
    };

    const list: { label: string; entries: SearchEntry[] }[] = [];
    const showPages = scope === 'all' || scope === 'pages';
    const showFaqs = scope === 'all' || scope === 'faqs';
    const showGuides = scope === 'all' || scope === 'guides';

    if (showPages && rawResults.trackingMatch) {
      list.push({
        label: rawResults.receiptKind === 'trace' ? 'Ledger trace' : 'Receipt lookup',
        entries: [toEntry('tracking', { code: rawResults.trackingMatch })],
      });
    }

    if (showPages && rawResults.pages.length) {
      list.push({
        label: trimmed ? 'Destinations' : 'Key destinations',
        entries: rawResults.pages.map((item) => toEntry('page', item)),
      });
    }

    if (showFaqs && rawResults.faqs.length) {
      list.push({
        label: trimmed ? 'Answers from FAQ' : 'Common questions',
        entries: rawResults.faqs.slice(0, trimmed ? 5 : 2).map((item) => toEntry('faq', item)),
      });
    }

    if (showGuides && rawResults.guides.length && (trimmed || scope === 'guides')) {
      list.push({
        label: 'Role guides',
        entries: rawResults.guides.map((item) => toEntry('guide', item)),
      });
    }

    if (showGuides && trimmed && rawResults.troubleshooting.length) {
      list.push({
        label: 'Troubleshooting',
        entries: rawResults.troubleshooting.map((item) => toEntry('issue', item)),
      });
    }

    return list;
  }, [rawResults, scope, trimmed]);

  const entries = useMemo(() => groups.flatMap((group) => group.entries), [groups]);
  const activeIndex = Math.min(active, Math.max(entries.length - 1, 0));
  const activeEntry = entries[activeIndex];

  const navigateWithClose = useCallback(
    (action: () => void) => {
      finishClose();
      action();
    },
    [finishClose]
  );

  const choose = useCallback(
    (entry: SearchEntry) => {
      writeRecent(trimmed);
      navigateWithClose(() => entry.run(navigate));
    },
    [trimmed, navigateWithClose, navigate]
  );

  const openFullSearch = () => {
    writeRecent(trimmed);
    const params = new URLSearchParams();
    if (trimmed) params.set('q', trimmed);
    if (scope !== 'all') params.set('type', scope);
    const search = params.toString();
    navigateWithClose(() => navigate(search ? `/search?${search}` : '/search'));
  };

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(entries.length ? (activeIndex + 1) % entries.length : 0);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(entries.length ? (activeIndex - 1 + entries.length) % entries.length : 0);
    } else if (event.key === 'Enter' && activeEntry) {
      event.preventDefault();
      choose(activeEntry);
    }
  };

  const scopes: { id: SearchScope; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: scopeCounts.all },
    { id: 'pages', label: 'Destinations', count: scopeCounts.pages },
    { id: 'faqs', label: 'FAQ', count: scopeCounts.faqs },
    { id: 'guides', label: 'Guides', count: scopeCounts.guides },
  ];

  let flatIndex = -1;

  return (
    <>
      <button
        type="button"
        className="cc-search-trigger"
        aria-label="Quick search"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Search (${SHORTCUT_LABEL})`}
        onClick={openPalette}
      >
        <Search size={18} strokeWidth={1.75} aria-hidden="true" />
        <span className="cc-search-trigger__text">Search…</span>
        <Kbd className="cc-search-trigger__kbd">{SHORTCUT_LABEL}</Kbd>
      </button>

      <dialog
        ref={dialogRef}
        className="cc-palette"
        aria-labelledby={headingId}
        {...({ closedby: 'any' } as Record<string, unknown>)}
      >
        <h1 id={headingId} className="cc-sr-only">
          Global search
        </h1>

        <div className="cc-palette__input">
          <Search size={19} strokeWidth={1.8} aria-hidden="true" />
          <input
            ref={inputRef}
            autoFocus
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={activeEntry ? `cc-palette-${activeEntry.key}` : undefined}
            aria-label="Search pages, FAQs, guides, or tracking ID"
            placeholder="Search pages, FAQs, guides, or MAL-… receipt"
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onInputKeyDown}
          />
          {query && (
            <button
              type="button"
              className="cc-palette__clear"
              aria-label="Clear search query"
              onClick={() => {
                setQuery('');
                setActive(0);
                inputRef.current?.focus();
              }}
            >
              <X size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <button type="button" className="cc-palette__esc" aria-label="Close search" onClick={() => void closePalette()}>
            Esc
          </button>
        </div>

        <div className="cc-palette__tabs" role="tablist" aria-label="Filter search results">
          {scopes.map((item) => {
            const activeTab = scope === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={activeTab}
                className={`cc-palette__tab${activeTab ? ' is-active' : ''}`}
                onClick={() => {
                  setScope(item.id);
                  setActive(0);
                }}
              >
                <span>{item.label}</span>
                {trimmed && item.id !== 'all' && <span className="cc-palette__tab-count">{item.count}</span>}
              </button>
            );
          })}
        </div>

        <div className="cc-palette__body">
          {!trimmed && recent.length > 0 && scope === 'all' && (
            <section className="cc-palette__group">
              <div className="cc-palette__group-head">
                <h2 className="cc-palette__heading">Recent searches</h2>
                <button
                  type="button"
                  className="cc-palette__clear-recent"
                  onClick={() => {
                    clearStoredRecent();
                    setRecent([]);
                  }}
                >
                  Clear
                </button>
              </div>
              <div className="cc-palette__recent-chips">
                {recent.map((term) => (
                  <button
                    key={term}
                    type="button"
                    className="cc-palette__recent-chip"
                    onClick={() => {
                      setQuery(term);
                      setActive(0);
                    }}
                  >
                    <History size={14} strokeWidth={1.75} aria-hidden="true" />
                    <span>{term}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <div id={listId} role="listbox" aria-label="Search results">
            {groups.map((group) => (
              <section className="cc-palette__group" key={group.label}>
                <h2 className="cc-palette__heading">{group.label}</h2>
                {group.entries.map((entry) => {
                  flatIndex += 1;
                  const index = flatIndex;
                  const meta = TYPE_META[entry.type];
                  const Icon = meta.icon;
                  const selected = index === activeIndex;
                  return (
                    <div
                      key={entry.key}
                      id={`cc-palette-${entry.key}`}
                      role="option"
                      aria-selected={selected}
                      className={`cc-palette__row${selected ? ' is-active' : ''}`}
                      onMouseMove={() => setActive(index)}
                      onClick={() => choose(entry)}
                    >
                      <span className={`cc-palette__type cc-palette__type--${meta.tone}`} aria-hidden="true">
                        <Icon size={17} strokeWidth={1.8} />
                      </span>
                      <span className="cc-palette__text">
                        <span className="cc-palette__title">
                          {entry.type === 'tracking' ? entry.title : <Highlight text={entry.title} query={trimmed} />}
                        </span>
                        <span className="cc-palette__subtitle">
                          {trimmed ? <Highlight text={entry.subtitle} query={trimmed} /> : entry.subtitle}
                        </span>
                      </span>
                      <span className="cc-palette__aside">
                        {entry.meta && <span className="cc-palette__meta">{entry.meta}</span>}
                        <CornerDownLeft size={14} className="cc-palette__enter" aria-hidden="true" />
                      </span>
                    </div>
                  );
                })}
              </section>
            ))}
          </div>

          {entries.length === 0 && (
            <div className="cc-palette__empty">
              <span className="cc-empty__icon" aria-hidden="true">
                <Search size={22} strokeWidth={1.6} />
              </span>
              <p className="cc-empty__title">
                {trimmed ? `No matches in ${scope === 'all' ? 'CharityChain' : scope} for “${trimmed}”` : 'Nothing in this filter'}
              </p>
              <p className="cc-empty__hint">
                Try a receipt code like MAL-…, search another word, or open the full Search page.
              </p>
              <div className="cc-palette__empty-actions">
                {scope !== 'all' && (
                  <button type="button" className="cc-btn cc-btn--secondary cc-btn--sm" onClick={() => setScope('all')}>
                    Show all scopes
                  </button>
                )}
                <button type="button" className="cc-btn cc-btn--primary cc-btn--sm" onClick={openFullSearch}>
                  Open Search page
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="cc-palette__footer">
          <div className="cc-palette__keys" aria-hidden="true">
            <span>
              <Kbd>
                <ArrowUp size={12} />
              </Kbd>
              <Kbd>
                <ArrowDown size={12} />
              </Kbd>
              move
            </span>
            <span>
              <Kbd>
                <CornerDownLeft size={12} />
              </Kbd>
              open
            </span>
            <span>
              <Kbd>esc</Kbd>
              close
            </span>
          </div>
          <button type="button" className="cc-palette__full-link" onClick={openFullSearch}>
            <span>{trimmed ? 'See all results' : 'Open Search page'}</span>
            <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </dialog>
    </>
  );
}
