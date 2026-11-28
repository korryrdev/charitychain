import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, MapPin, Package, ShieldCheck, Tag, TriangleAlert, X } from 'lucide-react';
import { adminApi } from '../../features/administration/services/admin.api';
import { getErrorMessage } from '../../services/errorMapper';

interface CategoryFormState {
  code: string;
  name: string;
  description: string;
}

interface LocationFormState {
  code: string;
  name: string;
}

interface InventoryCategoryRecord {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  active?: boolean;
  _count?: { items?: number };
}

interface InventoryLocationRecord {
  id: string;
  code: string;
  name: string;
  active?: boolean;
  _count?: { batches?: number };
}

const emptyCategory: CategoryFormState = { code: '', name: '', description: '' };
const emptyLocation: LocationFormState = { code: '', name: '' };

export function InventoryConfigurationPage() {
  const [category, setCategory] = useState<CategoryFormState>(emptyCategory);
  const [location, setLocation] = useState<LocationFormState>(emptyLocation);
  const [categories, setCategories] = useState<InventoryCategoryRecord[]>([]);
  const [locations, setLocations] = useState<InventoryLocationRecord[]>([]);
  const [savingCategory, setSavingCategory] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadExisting = useCallback(async () => {
    const [catRes, locRes] = await Promise.all([
      adminApi.inventoryCategories().catch(() => null),
      adminApi.inventoryLocations().catch(() => null),
    ]);
    return {
      categories: Array.isArray(catRes?.categories) ? (catRes.categories as InventoryCategoryRecord[]) : [],
      locations: Array.isArray(locRes?.locations) ? (locRes.locations as InventoryLocationRecord[]) : [],
    };
  }, []);

  useEffect(() => {
    let active = true;
    loadExisting().then((res) => {
      if (!active) return;
      setCategories(res.categories);
      setLocations(res.locations);
    });
    return () => {
      active = false;
    };
  }, [loadExisting]);

  const createCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setSavingCategory(true);
    try {
      const code = category.code.trim().toUpperCase();
      await adminApi.createInventoryCategory({
        code,
        name: category.name.trim(),
        ...(category.description.trim() ? { description: category.description.trim() } : {}),
      });
      setCategory(emptyCategory);
      const next = await loadExisting();
      setCategories(next.categories);
      setMessage(`Category ${code} saved and available for physical-goods intake.`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to save goods category.'));
    } finally {
      setSavingCategory(false);
    }
  };

  const createLocation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setSavingLocation(true);
    try {
      const code = location.code.trim().toUpperCase();
      await adminApi.createInventoryLocation({
        code,
        name: location.name.trim(),
      });
      setLocation(emptyLocation);
      const next = await loadExisting();
      setLocations(next.locations);
      setMessage(`Storage location ${code} saved.`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to save storage location.'));
    } finally {
      setSavingLocation(false);
    }
  };

  return (
    <main className="portal-page admin-page access-workspace inventory-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Inventory configuration</p>
          <h1>Categories & storage locations</h1>
          <p className="cc-policy-lead">
            Controlled reference values for physical-goods intake. Saving an existing code updates its details safely.
          </p>
        </div>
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

      <div className="cc-inv-grid">
        <section className="cc-policy-card cc-inv-card" aria-labelledby="cat-form-title">
          <div className="cc-inv-card__head">
            <span className="cc-inv-card__icon" aria-hidden="true">
              <Tag size={18} strokeWidth={1.9} />
            </span>
            <div>
              <h2 id="cat-form-title">Goods categories</h2>
              <p className="cc-policy-card__sub">Group physical items under standardized categories.</p>
            </div>
          </div>

          <form className="cc-inv-form" onSubmit={createCategory}>
            <div className="cc-policy-field">
              <label htmlFor="cat-code">Category code</label>
              <span id="cat-code-hint" className="cc-policy-field__hint">
                Uppercase letters, numbers, or underscores (e.g. PERSONAL_CARE).
              </span>
              <input
                id="cat-code"
                name="code"
                type="text"
                value={category.code}
                onChange={(event) => setCategory({ ...category, code: event.target.value.toUpperCase() })}
                placeholder="PERSONAL_CARE"
                pattern="^[A-Za-z0-9_]{2,40}$"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-describedby="cat-code-hint"
                required
              />
            </div>

            <div className="cc-policy-field">
              <label htmlFor="cat-name">Display name</label>
              <input
                id="cat-name"
                name="name"
                type="text"
                minLength={2}
                maxLength={100}
                value={category.name}
                onChange={(event) => setCategory({ ...category, name: event.target.value })}
                placeholder="Personal care"
                required
              />
            </div>

            <div className="cc-policy-field">
              <label htmlFor="cat-desc">Description (optional)</label>
              <textarea
                id="cat-desc"
                name="description"
                rows={2}
                maxLength={500}
                value={category.description}
                onChange={(event) => setCategory({ ...category, description: event.target.value })}
                placeholder="Soaps, sanitary pads, hygiene essentials"
              />
            </div>

            <button type="submit" className="cc-btn cc-btn--primary" disabled={savingCategory}>
              {savingCategory ? 'Saving…' : 'Save category'}
            </button>
          </form>

          {categories.length > 0 && (
            <div className="cc-inv-list-wrap">
              <h3>Configured categories ({categories.length})</h3>
              <ul className="cc-inv-list">
                {categories.map((item) => (
                  <li key={item.id}>
                    <div className="cc-inv-list__info">
                      <div className="cc-inv-list__top">
                        <code>{item.code}</code>
                        <strong>{item.name}</strong>
                      </div>
                      {item.description && <span>{item.description}</span>}
                    </div>
                    <button
                      type="button"
                      className="cc-btn cc-btn--ghost cc-btn--sm"
                      onClick={() =>
                        setCategory({
                          code: item.code,
                          name: item.name,
                          description: item.description ?? '',
                        })
                      }
                    >
                      Edit
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="cc-policy-card cc-inv-card" aria-labelledby="loc-form-title">
          <div className="cc-inv-card__head">
            <span className="cc-inv-card__icon" aria-hidden="true">
              <MapPin size={18} strokeWidth={1.9} />
            </span>
            <div>
              <h2 id="loc-form-title">Storage locations</h2>
              <p className="cc-policy-card__sub">Physical stores and pharmacy bays where batches sit.</p>
            </div>
          </div>

          <form className="cc-inv-form" onSubmit={createLocation}>
            <div className="cc-policy-field">
              <label htmlFor="loc-code">Location code</label>
              <span id="loc-code-hint" className="cc-policy-field__hint">
                Uppercase code with underscores or hyphens (e.g. MAIN_STORE).
              </span>
              <input
                id="loc-code"
                name="code"
                type="text"
                value={location.code}
                onChange={(event) => setLocation({ ...location, code: event.target.value.toUpperCase() })}
                placeholder="MAIN_STORE"
                pattern="^[A-Za-z0-9_-]{2,40}$"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-describedby="loc-code-hint"
                required
              />
            </div>

            <div className="cc-policy-field">
              <label htmlFor="loc-name">Location name</label>
              <input
                id="loc-name"
                name="name"
                type="text"
                minLength={2}
                maxLength={100}
                value={location.name}
                onChange={(event) => setLocation({ ...location, name: event.target.value })}
                placeholder="Main donation store"
                required
              />
            </div>

            <button type="submit" className="cc-btn cc-btn--primary" disabled={savingLocation}>
              {savingLocation ? 'Saving…' : 'Save location'}
            </button>
          </form>

          {locations.length > 0 && (
            <div className="cc-inv-list-wrap">
              <h3>Configured locations ({locations.length})</h3>
              <ul className="cc-inv-list">
                {locations.map((item) => (
                  <li key={item.id}>
                    <div className="cc-inv-list__info">
                      <div className="cc-inv-list__top">
                        <code>{item.code}</code>
                        <strong>{item.name}</strong>
                      </div>
                      {typeof item._count?.batches === 'number' && (
                        <span>
                          {item._count.batches} stock {item._count.batches === 1 ? 'batch' : 'batches'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="cc-btn cc-btn--ghost cc-btn--sm"
                      onClick={() => setLocation({ code: item.code, name: item.name })}
                    >
                      Edit
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <footer className="cc-health-note">
        <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
        <span>
          <Package size={14} className="inline-block mr-1 align-text-bottom" aria-hidden="true" />
          Only donor-confirmed and inspection-accepted goods enter available inventory; every stock adjustment requires a logged reason.
        </span>
      </footer>
    </main>
  );
}
