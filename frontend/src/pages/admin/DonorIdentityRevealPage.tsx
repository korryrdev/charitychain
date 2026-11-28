import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/services/errorMapper';
import type { MaskedDonorReferenceItem, RevealedDonorReferenceResult } from '@/types';
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Lock,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';

type ModeFilter = 'ALL' | 'ANONYMOUS' | 'PUBLIC';

export function DonorIdentityRevealPage() {
  const revealDialogRef = useRef<HTMLDialogElement | null>(null);

  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<ModeFilter>('ALL');
  const [items, setItems] = useState<MaskedDonorReferenceItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<MaskedDonorReferenceItem | null>(null);
  const [reason, setReason] = useState('');
  const [revealError, setRevealError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [revealed, setRevealed] = useState<RevealedDonorReferenceResult | null>(null);

  const fetchReferences = useCallback(async (queryText: string, isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    }
    try {
      const res = await api.listMaskedDonorReferences({ search: queryText, pageSize: 50 });
      setItems(res.items ?? []);
      setTotal(typeof res.total === 'number' ? res.total : (res.items?.length ?? 0));
      setError(null);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to load masked donor references.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    api
      .listMaskedDonorReferences({ search: appliedSearch, pageSize: 50 })
      .then((res) => {
        if (!active) return;
        setItems(res.items ?? []);
        setTotal(typeof res.total === 'number' ? res.total : (res.items?.length ?? 0));
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(getErrorMessage(err, 'Failed to load masked donor references.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [appliedSearch]);

  useEffect(() => {
    const dialog = revealDialogRef.current;
    if (!dialog) return;
    if (selected) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [selected]);

  const closeRevealDialog = () => {
    const dialog = revealDialogRef.current;
    if (dialog?.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
    setSelected(null);
    setReason('');
    setRevealError(null);
  };

  const handleDialogClose = () => {
    const dialog = revealDialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    setSelected(null);
    setReason('');
    setRevealError(null);
  };

  const stats = useMemo(() => {
    const anonymousCount = items.filter((i) => i.displayMode === 'ANONYMOUS').length;
    const publicCount = items.length - anonymousCount;
    const totalDonations = items.reduce((sum, i) => sum + Number(i.donationCount || 0), 0);
    return { anonymousCount, publicCount, totalDonations };
  }, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (modeFilter === 'ANONYMOUS') return item.displayMode === 'ANONYMOUS';
      if (modeFilter === 'PUBLIC') return item.displayMode !== 'ANONYMOUS';
      return true;
    });
  }, [items, modeFilter]);

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setAppliedSearch(search.trim());
  };

  const handleClearSearch = () => {
    setSearch('');
    setModeFilter('ALL');
    if (appliedSearch) {
      setLoading(true);
      setAppliedSearch('');
    }
  };

  const handleRevealSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setRevealError('A justification reason of at least 10 characters is required.');
      return;
    }
    setSubmitting(true);
    setRevealError(null);
    try {
      const result = await api.revealDonorReference(selected.donorRef, trimmed);
      setRevealed(result);
      closeRevealDialog();
    } catch (err: unknown) {
      setRevealError(getErrorMessage(err, 'Failed to reveal donor identity.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="portal-page admin-page access-workspace donor-reveal-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Donor identity governance (FR-DON-15)</p>
          <h1>Masked donor reference registry</h1>
          <p className="cc-policy-lead">
            Donor references remain masked by default across administration screens. Revealing an identity requires a documented justification (minimum 10 characters) and appends an immutable entry to the hash-chained audit ledger.
          </p>
        </div>

        <button
          type="button"
          className="cc-btn cc-btn--secondary cc-btn--sm"
          onClick={() => void fetchReferences(appliedSearch, true)}
          disabled={loading || refreshing}
        >
          <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
          <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </header>

      {error && (
        <div role="alert" className="cc-notice cc-notice--danger cc-access-banner">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <p>{error}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {revealed && (
        <section
          role="status"
          aria-label="Audited donor identity disclosure"
          className="cc-donor-disclosure"
        >
          <div className="cc-donor-disclosure__body">
            <span className="cc-donor-disclosure__icon" aria-hidden="true">
              <ShieldCheck size={20} strokeWidth={2} />
            </span>
            <div>
              <p className="cc-pharmacy-receipt__label">Audited donor identity disclosure</p>
              <strong className="cc-donor-disclosure__name">
                {revealed.name} <span className="cc-cases-cat">{revealed.displayMode}</span>
              </strong>
              <p className="cc-donor-disclosure__meta">
                Reference <code className="cc-graph-code">{revealed.donorRef}</code>
                {revealed.auditEventId && (
                  <>
                    {' · '}Immutable audit event{' '}
                    <code className="cc-graph-code">{revealed.auditEventId}</code>
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => setRevealed(null)}
          >
            <EyeOff size={15} aria-hidden="true" />
            <span>Re-mask identity</span>
          </button>
        </section>
      )}

      <section className="cc-policy-summary" aria-label="Donor reference registry summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Masked references</span>
            <Users size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{total.toLocaleString()}</strong>
          <p className="cc-policy-stat__sub">
            {stats.totalDonations.toLocaleString()} linked donation lot(s)
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Privacy preference</span>
            <Lock size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {stats.anonymousCount} anonymous
          </strong>
          <p className="cc-policy-stat__sub">
            {stats.publicCount} named or alias opt-in(s)
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Reveal safeguard</span>
            <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">Audited</strong>
          <p className="cc-policy-stat__sub">
            Min 10-character reason logged to AuditEvent
          </p>
        </article>
      </section>

      <section className="cc-policy-card" aria-labelledby="donor-registry-title">
        <div className="cc-policy-card__head">
          <div>
            <h2 id="donor-registry-title">Registered donor references</h2>
            <p className="cc-policy-card__sub">
              Search by HMAC reference hash or masked display name to inspect or perform a justified reveal.
            </p>
          </div>

          <div className="cc-registry-pills" role="group" aria-label="Filter by display mode">
            {(
              [
                { id: 'ALL', label: 'All' },
                { id: 'ANONYMOUS', label: 'Anonymous' },
                { id: 'PUBLIC', label: 'Named / Alias' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`cc-registry-pill${modeFilter === opt.id ? ' is-active' : ''}`}
                aria-pressed={modeFilter === opt.id}
                onClick={() => setModeFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <search>
          <form onSubmit={handleSearch} className="cc-donor-search-form" aria-label="Search donor references">
            <div className="cc-pharmacy-search cc-donor-search-input">
              <Search size={15} aria-hidden="true" />
              <label htmlFor="donor-ref-search" className="cc-sr-only">
                Filter by donorRef hash or masked display
              </label>
              <input
                id="donor-ref-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by donorRef hash or masked display"
              />
            </div>

            <button type="submit" className="cc-btn cc-btn--primary cc-btn--sm">
              Search
            </button>

            {(appliedSearch || search || modeFilter !== 'ALL') && (
              <button
                type="button"
                className="cc-btn cc-btn--ghost cc-btn--sm"
                onClick={handleClearSearch}
              >
                Clear
              </button>
            )}
          </form>
        </search>

        {loading ? (
          <p className="cc-registry-muted">Loading masked donor references…</p>
        ) : filteredItems.length === 0 ? (
          <div className="cc-cases-empty">
            <span className="cc-empty__icon" aria-hidden="true">
              <Lock size={22} strokeWidth={1.6} />
            </span>
            <h3>
              {items.length === 0 && !appliedSearch
                ? 'No donor references recorded yet'
                : 'No donor references match this filter'}
            </h3>
            <p>
              {items.length === 0 && !appliedSearch
                ? 'Verified donation lots and donor recognition preference records will populate this masked registry automatically.'
                : 'Clear your search or display mode filter to view all masked references.'}
            </p>
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="donor-registry-title"
            className="cc-responsive-table-wrap"
          >
            <table className="cc-responsive-table cc-donor-table">
              <caption className="cc-sr-only">
                Masked donor reference registry and audited reveal controls
              </caption>
              <thead>
                <tr>
                  <th scope="col">Masked name</th>
                  <th scope="col">Donor reference</th>
                  <th scope="col">Display mode</th>
                  <th scope="col">Donations</th>
                  <th scope="col" className="is-right">
                    Audit action
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => (
                  <tr key={item.donorRef}>
                    <th scope="row">{item.maskedName}</th>
                    <td className="cc-pharmacy-num">
                      {item.donorRef.length > 22
                        ? `${item.donorRef.slice(0, 22)}…`
                        : item.donorRef}
                    </td>
                    <td>
                      <span className="cc-cases-cat">{item.displayMode}</span>
                    </td>
                    <td className="cc-pharmacy-num">{item.donationCount}</td>
                    <td className="is-right">
                      <button
                        type="button"
                        className="cc-btn cc-btn--secondary cc-btn--sm"
                        onClick={() => {
                          setSelected(item);
                          setReason('');
                          setRevealError(null);
                        }}
                      >
                        <Eye size={14} aria-hidden="true" />
                        <span>Reveal with reason</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <aside className="cc-overview-boundary" aria-label="Privacy safeguard">
        <Shield size={18} strokeWidth={1.9} aria-hidden="true" />
        <div>
          <strong>KDPA 2018 masking &amp; audit trail</strong>
          <p>
            Raw donor identities are never exposed in list queries. Every disclosure records your actor ID, timestamp, and justification under action <code>DONOR_IDENTITY_REVEALED</code> in the immutable audit chain.
          </p>
        </div>
      </aside>

      <dialog
        ref={revealDialogRef}
        className="cc-pharmacy-dialog"
        aria-labelledby="reveal-donor-dialog-title"
        onClose={handleDialogClose}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        {selected && (
          <div className="cc-pharmacy-dialog__panel">
            <header className="cc-pharmacy-dialog__head">
              <div>
                <h1 id="reveal-donor-dialog-title">Confirm audited donor reveal</h1>
                <p className="cc-policy-card__sub">
                  Masked display: <strong>{selected.maskedName}</strong> ({selected.displayMode})
                </p>
              </div>
              <button
                type="button"
                className="cc-icon-btn"
                aria-label="Close reveal dialog"
                onClick={closeRevealDialog}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>

            <form
              noValidate
              onSubmit={handleRevealSubmit}
              className="cc-inv-form"
              aria-labelledby="reveal-donor-dialog-title"
            >
              <div className="cc-pharmacy-dialog__meta">
                <span>Donor reference</span>
                <code className="cc-graph-code">
                  {selected.donorRef.length > 24
                    ? `${selected.donorRef.slice(0, 24)}…`
                    : selected.donorRef}
                </code>
              </div>

              {revealError && (
                <div role="alert" className="cc-notice cc-notice--danger">
                  <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" />
                  <p>{revealError}</p>
                </div>
              )}

              <div className="cc-policy-field">
                <label htmlFor="reveal-reason">Justification reason</label>
                <span id="reveal-reason-hint" className="cc-policy-field__hint">
                  Minimum 10 characters ({reason.trim().length}/10). Permanently recorded in the audit ledger.
                </span>
                <textarea
                  id="reveal-reason"
                  name="reason"
                  rows={3}
                  autoFocus
                  required
                  minLength={10}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    if (revealError) setRevealError(null);
                  }}
                  placeholder="Enter compliance or audit justification"
                  aria-describedby="reveal-reason-hint"
                />
              </div>

              <div className="cc-pharmacy-dialog__actions">
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  onClick={closeRevealDialog}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cc-btn cc-btn--primary cc-btn--sm"
                  disabled={submitting}
                >
                  <Eye size={14} aria-hidden="true" />
                  <span>{submitting ? 'Logging & revealing…' : 'Confirm audited reveal'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </dialog>
    </main>
  );
}
