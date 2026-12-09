import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { adminApi } from '../../features/administration/services/admin.api';
import { getErrorMessage } from '../../services/errorMapper';

type StatusFilter = 'ALL' | 'ACTIVE' | 'PAUSED';

export interface EligibilityCriterionRecord {
  id: string;
  title: string;
  category: string;
  threshold?: string | null;
  description?: string | null;
  required: boolean;
  active: boolean;
  displayOrder: number;
  createdAt?: string;
  _count?: { checks?: number };
}

interface CriterionFormState {
  id: string | null;
  title: string;
  category: string;
  threshold: string;
  description: string;
  required: boolean;
}

const LEGACY_CATEGORY_LABELS: Record<string, string> = {
  FEES_AND_FINANCE: 'Fees & finance',
  FAMILY_SUPPORT: 'Parent / guardian support',
  ACADEMIC_STATUS: 'Academic status',
  WELFARE: 'Student welfare',
  DOCUMENTATION: 'Supporting documents',
  GENERAL: 'General',
};

const SUGGESTED_CATEGORIES = [
  'Fees & finance',
  'Parent / guardian support',
  'Academic status',
  'Student welfare',
  'Supporting documents',
  'General',
] as const;

const displayCategory = (value: string): string => {
  const trimmed = value.trim();
  return LEGACY_CATEGORY_LABELS[trimmed] ?? trimmed;
};

const emptyForm: CriterionFormState = {
  id: null,
  title: '',
  category: '',
  threshold: '',
  description: '',
  required: true,
};

export function PolicyConfigurationPage() {
  const tableCaptionId = useId();
  const titleInputRef = useRef<HTMLInputElement>(null);

  const [criteria, setCriteria] = useState<EligibilityCriterionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<CriterionFormState>(emptyForm);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCriteria = useCallback(async () => {
    try {
      const response = (await adminApi.eligibilityCriteria()) as {
        criteria?: EligibilityCriterionRecord[];
      };
      setCriteria(Array.isArray(response?.criteria) ? response.criteria : []);
      setError(null);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Could not load eligibility criteria.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCriteria();
  }, [loadCriteria]);

  const existingCategories = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of criteria) {
      const label = displayCategory(item.category);
      const key = label.toLowerCase();
      if (!map.has(key)) map.set(key, label);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [criteria]);

  const categorySuggestions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const entry of [...existingCategories, ...SUGGESTED_CATEGORIES]) {
      const key = entry.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(entry);
    }
    return list;
  }, [existingCategories]);

  const metrics = useMemo(() => {
    const active = criteria.filter((item) => item.active);
    const mandatory = active.filter((item) => item.required);
    const supporting = active.filter((item) => !item.required);
    const paused = criteria.filter((item) => !item.active);
    return {
      activeCount: active.length,
      mandatoryCount: mandatory.length,
      supportingCount: supporting.length,
      pausedCount: paused.length,
    };
  }, [criteria]);

  const filteredCriteria = useMemo(() => {
    const query = search.trim().toLowerCase();
    return criteria.filter((item) => {
      const label = displayCategory(item.category);
      if (categoryFilter !== 'ALL' && label.toLowerCase() !== categoryFilter.toLowerCase()) return false;
      if (statusFilter === 'ACTIVE' && !item.active) return false;
      if (statusFilter === 'PAUSED' && item.active) return false;
      if (!query) return true;
      return (
        item.title.toLowerCase().includes(query) ||
        (item.threshold ?? '').toLowerCase().includes(query) ||
        (item.description ?? '').toLowerCase().includes(query) ||
        label.toLowerCase().includes(query)
      );
    });
  }, [criteria, search, categoryFilter, statusFilter]);

  const focusComposer = () => {
    titleInputRef.current?.focus();
    titleInputRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const normalizedCategory = form.category.trim();
      const payload = {
        title: form.title.trim(),
        category: normalizedCategory,
        threshold: form.threshold.trim() || null,
        description: form.description.trim() || null,
        required: form.required,
      };
      if (form.id) {
        await adminApi.updateEligibilityCriterion(form.id, payload);
        setForm({ ...emptyForm, category: normalizedCategory });
        await loadCriteria();
        setMessage(`Updated eligibility criterion "${payload.title}".`);
      } else {
        await adminApi.createEligibilityCriterion({ ...payload, active: true });
        setForm({ ...emptyForm, category: normalizedCategory });
        await loadCriteria();
        setMessage(`Added "${payload.title}" to the committee review checklist.`);
      }
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Could not save eligibility criterion.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (item: EligibilityCriterionRecord) => {
    setError(null);
    setMessage(null);
    setBusyId(item.id);
    try {
      const nextActive = !item.active;
      await adminApi.updateEligibilityCriterion(item.id, { active: nextActive });
      await loadCriteria();
      setMessage(
        nextActive
          ? `"${item.title}" is now active on the committee checklist.`
          : `"${item.title}" has been paused and hidden from new committee reviews.`
      );
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Could not update criterion status.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: EligibilityCriterionRecord) => {
    setError(null);
    setMessage(null);
    setBusyId(item.id);
    try {
      await adminApi.deleteEligibilityCriterion(item.id);
      if (form.id === item.id) {
        setForm(emptyForm);
      }
      await loadCriteria();
      setMessage(`Removed eligibility criterion "${item.title}".`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Could not delete eligibility criterion.'));
    } finally {
      setBusyId(null);
    }
  };

  const startEdit = (item: EligibilityCriterionRecord) => {
    setError(null);
    setMessage(null);
    setForm({
      id: item.id,
      title: item.title,
      category: displayCategory(item.category),
      threshold: item.threshold ?? '',
      description: item.description ?? '',
      required: item.required,
    });
    focusComposer();
  };

  return (
    <main className="portal-page admin-page access-workspace inventory-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Eligibility criteria</p>
          <h1>Student funding eligibility criteria</h1>
          <p className="cc-policy-lead">
            Configure the exact criteria, categories, and thresholds committee members tick off when reviewing student funding applications. Automated scoring is replaced by manual committee checklist verification.
          </p>
        </div>

        <button type="button" className="cc-btn cc-btn--primary" onClick={focusComposer}>
          <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
          <span>New criterion</span>
        </button>
      </header>

      {error && (
        <div className="cc-notice cc-notice--danger cc-access-banner" role="alert">
          <TriangleAlert size={18} strokeWidth={2} aria-hidden="true" />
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

      {message && (
        <div className="cc-notice cc-notice--success cc-access-banner" role="status">
          <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          <p>{message}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss message"
            onClick={() => setMessage(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      <section className="cc-inv-kpi-strip" aria-label="Eligibility criteria summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <span className="cc-policy-stat__label">Active on checklist</span>
          <strong className="cc-policy-stat__value">{metrics.activeCount}</strong>
          <p className="cc-policy-stat__sub">Shown as checkboxes on committee case reviews</p>
        </article>
        <article className="cc-policy-stat">
          <span className="cc-policy-stat__label">Mandatory thresholds</span>
          <strong className="cc-policy-stat__value">{metrics.mandatoryCount}</strong>
          <p className="cc-policy-stat__sub">Required before verifying an application for approval</p>
        </article>
        <article className="cc-policy-stat">
          <span className="cc-policy-stat__label">Supporting checks</span>
          <strong className="cc-policy-stat__value">{metrics.supportingCount}</strong>
          <p className="cc-policy-stat__sub">Additional criteria for committee judgment</p>
        </article>
        <article className="cc-policy-stat">
          <span className="cc-policy-stat__label">Paused / inactive</span>
          <strong className="cc-policy-stat__value">{metrics.pausedCount}</strong>
          <p className="cc-policy-stat__sub">Retained for past audits, hidden from new reviews</p>
        </article>
      </section>

      <section className="cc-policy-card cc-inv-composer" aria-labelledby="criterion-form-title">
        <div className="cc-inv-composer__head">
          <div>
            <h2 id="criterion-form-title">
              {form.id ? 'Edit eligibility criterion' : 'Add eligibility criterion'}
            </h2>
            <p className="cc-policy-card__sub">
              Type any existing or new category name. Active criteria appear immediately as checkboxes on the committee review page.
            </p>
          </div>
        </div>

        <form className="cc-inv-composer-form" aria-labelledby="criterion-form-title" onSubmit={handleSubmit}>
          <div className="cc-crit-form-row">
            <div className="cc-policy-field">
              <label htmlFor="crit-title">Criterion title</label>
              <input
                ref={titleInputRef}
                id="crit-title"
                name="title"
                type="text"
                minLength={3}
                maxLength={160}
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                placeholder="e.g. Fees not paid by parents or guardians"
                required
              />
            </div>

            <div className="cc-policy-field">
              <label htmlFor="crit-category">Category</label>
              <input
                id="crit-category"
                name="category"
                type="text"
                list="cc-criterion-categories"
                minLength={2}
                maxLength={80}
                value={form.category}
                onChange={(event) => setForm({ ...form, category: event.target.value })}
                placeholder="Type or select a category…"
                required
              />
              <datalist id="cc-criterion-categories">
                {categorySuggestions.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div className="cc-policy-field">
              <label htmlFor="crit-required">Requirement level</label>
              <select
                id="crit-required"
                name="required"
                value={form.required ? 'MANDATORY' : 'SUPPORTING'}
                onChange={(event) => setForm({ ...form, required: event.target.value === 'MANDATORY' })}
              >
                <option value="MANDATORY">Mandatory threshold</option>
                <option value="SUPPORTING">Supporting check</option>
              </select>
            </div>
          </div>

          <div className="cc-inv-unit-bar" aria-label="Quick category presets">
            <span className="cc-inv-unit-bar__label">Categories (click to reuse or type a new one above):</span>
            {categorySuggestions.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`cc-inv-unit-chip${
                  form.category.trim().toLowerCase() === cat.toLowerCase() ? ' is-selected' : ''
                }`}
                onClick={() => setForm((prev) => ({ ...prev, category: cat }))}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="cc-crit-form-row--two">
            <div className="cc-policy-field">
              <label htmlFor="crit-threshold">Threshold or rule (optional)</label>
              <input
                id="crit-threshold"
                name="threshold"
                type="text"
                maxLength={240}
                value={form.threshold}
                onChange={(event) => setForm({ ...form, threshold: event.target.value })}
                placeholder="e.g. Unpaid school fee balance above KES 10,000 or no guardian payment"
              />
            </div>

            <div className="cc-policy-field">
              <label htmlFor="crit-description">Guidance for committee (optional)</label>
              <input
                id="crit-description"
                name="description"
                type="text"
                maxLength={500}
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                placeholder="e.g. Verify fee statement or guardian declaration before ticking"
              />
            </div>
          </div>

          <div className="cc-inv-actions">
            <button type="submit" className="cc-btn cc-btn--primary" disabled={saving}>
              {saving ? 'Saving…' : form.id ? 'Update criterion' : 'Add criterion'}
            </button>
            {form.id && (
              <button
                type="button"
                className="cc-btn cc-btn--secondary"
                onClick={() => setForm(emptyForm)}
              >
                Cancel edit
              </button>
            )}
          </div>
        </form>
      </section>

      <div className="cc-access-toolbar cc-inv-toolbar">
        <label className="cc-access-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Filter eligibility criteria"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search criteria by title, threshold, or category…"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          {search && (
            <button
              type="button"
              className="cc-registry-search__clear"
              aria-label="Clear search"
              onClick={() => setSearch('')}
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </label>

        <div className="cc-inv-toolbar__controls">
          <select
            aria-label="Filter by category"
            className="cc-inv-filter-select"
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
          >
            <option value="ALL">All categories ({existingCategories.length})</option>
            {existingCategories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <div className="cc-filter-pills" role="group" aria-label="Filter by status">
            {(
              [
                ['ALL', `All (${criteria.length})`],
                ['ACTIVE', `Active (${metrics.activeCount})`],
                ['PAUSED', `Paused (${metrics.pausedCount})`],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={statusFilter === value}
                className={`cc-chip${statusFilter === value ? ' is-selected' : ''}`}
                onClick={() => setStatusFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="cc-policy-skeleton">Loading eligibility criteria…</div>
      ) : criteria.length === 0 ? (
        <div className="cc-inv-empty-state">
          <span className="cc-inv-card__icon" aria-hidden="true">
            <ClipboardCheck size={20} strokeWidth={1.8} />
          </span>
          <h3>No eligibility criteria configured yet</h3>
          <p>
            Add criteria above (for example, school fees balance or whether fees are paid by parents or guardians) so the committee can check them off when reviewing student funding applications.
          </p>
        </div>
      ) : filteredCriteria.length === 0 ? (
        <div className="cc-inv-empty-state">
          <h3>No matching criteria</h3>
          <p>No configured eligibility criteria match your current search or filters.</p>
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => {
              setSearch('');
              setCategoryFilter('ALL');
              setStatusFilter('ALL');
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div tabIndex={0} role="region" aria-labelledby={tableCaptionId} className="cc-table-wrap cc-inv-table-wrap">
          <table className="cc-users-table cc-inv-table">
            <caption id={tableCaptionId} className="visually-hidden">
              Configured student funding eligibility criteria ({filteredCriteria.length})
            </caption>
            <thead>
              <tr>
                <th scope="col">Criterion &amp; threshold</th>
                <th scope="col">Category</th>
                <th scope="col">Requirement</th>
                <th scope="col">Committee checklist</th>
                <th scope="col" className="cc-inv-num-col">Reviews</th>
                <th scope="col" className="cc-inv-actions-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCriteria.map((entry) => {
                const checkCount = entry._count?.checks ?? 0;
                const rowBusy = busyId === entry.id;
                const isEditing = form.id === entry.id;
                return (
                  <tr
                    key={entry.id}
                    className={`${!entry.active ? 'cc-inv-row--hidden' : ''}${isEditing ? ' cc-inv-row--editing' : ''}`.trim() || undefined}
                  >
                    <th scope="row" className="cc-inv-item-cell">
                      <span className="cc-inv-item-cell__name">{entry.title}</span>
                      {entry.threshold && (
                        <span className="cc-crit-threshold-text">Threshold: {entry.threshold}</span>
                      )}
                      {entry.description && (
                        <span className="cc-inv-item-cell__desc">{entry.description}</span>
                      )}
                    </th>
                    <td data-label="Category">
                      <span className="cc-inv-unit-tag">{displayCategory(entry.category)}</span>
                    </td>
                    <td data-label="Requirement">
                      <span
                        className={`cc-policy-badge ${
                          entry.required ? 'cc-policy-badge--active' : 'cc-policy-badge--archived'
                        }`}
                      >
                        {entry.required ? 'Mandatory' : 'Supporting'}
                      </span>
                    </td>
                    <td data-label="Committee checklist">
                      <span
                        className={`cc-status-pill ${
                          entry.active ? 'cc-status-pill--active' : 'cc-inv-status--hidden'
                        }`}
                      >
                        <span className="cc-status-pill__dot" aria-hidden="true" />
                        <span>{entry.active ? 'Active on checklist' : 'Paused'}</span>
                      </span>
                    </td>
                    <td data-label="Reviews" className="cc-inv-num-cell">
                      {checkCount > 0 ? (
                        <strong>
                          {checkCount} {checkCount === 1 ? 'review' : 'reviews'}
                        </strong>
                      ) : (
                        <span className="cc-inv-muted">Unused</span>
                      )}
                    </td>
                    <td data-label="Actions" className="cc-inv-actions-cell">
                      <div className="cc-row-actions cc-inv-row-actions--end">
                        <button
                          type="button"
                          className="cc-btn cc-btn--ghost cc-btn--sm"
                          onClick={() => startEdit(entry)}
                          disabled={rowBusy}
                        >
                          <Pencil size={13} aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          className="cc-btn cc-btn--ghost cc-btn--sm"
                          onClick={() => void handleToggleActive(entry)}
                          disabled={rowBusy}
                        >
                          {entry.active ? (
                            <>
                              <EyeOff size={13} aria-hidden="true" />
                              <span>Pause</span>
                            </>
                          ) : (
                            <>
                              <Eye size={13} aria-hidden="true" />
                              <span>Enable</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          className="cc-btn cc-btn--ghost cc-btn--sm cc-btn--danger-text"
                          onClick={() => void handleDelete(entry)}
                          disabled={rowBusy || checkCount > 0}
                          title={
                            checkCount > 0
                              ? 'Criteria with recorded committee reviews cannot be deleted; use Pause instead.'
                              : `Delete ${entry.title}`
                          }
                        >
                          <Trash2 size={13} aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <footer className="cc-health-note">
        <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
        <span>
          Only active criteria configured here appear as checkboxes for committee members during application review; paused criteria retain prior audit records.
        </span>
      </footer>
    </main>
  );
}
