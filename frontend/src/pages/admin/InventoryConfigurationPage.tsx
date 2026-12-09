import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  List,
  MapPin,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Tag,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { adminApi } from '../../features/administration/services/admin.api';
import { getErrorMessage } from '../../services/errorMapper';

type InventoryTab = 'goods' | 'categories' | 'locations';
type VisibilityFilter = 'ALL' | 'VISIBLE' | 'HIDDEN';
type GoodsArrangeMode = 'grouped' | 'alphabetical';

interface CategoryFormState {
  code: string;
  name: string;
  description: string;
  editingCode: string | null;
}

interface LocationFormState {
  code: string;
  name: string;
  editingCode: string | null;
}

interface ItemFormState {
  id: string | null;
  name: string;
  unit: string;
  categoryId: string;
}

interface InventoryCategoryRecord {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  active?: boolean;
  _count?: { items?: number };
}

interface InventoryItemRecord {
  id: string;
  categoryId: string;
  sku: string;
  name: string;
  unit: string;
  active: boolean;
  category?: {
    id: string;
    code: string;
    name: string;
    active?: boolean;
  };
  _count?: { batches?: number };
}

interface InventoryLocationRecord {
  id: string;
  code: string;
  name: string;
  active?: boolean;
  _count?: { batches?: number };
}

const COMMON_UNITS = [
  'packet',
  'pack',
  'kg',
  'litre',
  'bottle',
  'bar',
  'box',
  'carton',
  'piece',
  'book',
  'pair',
  'roll',
  'tube',
  'bag',
] as const;

const emptyCategory: CategoryFormState = { code: '', name: '', description: '', editingCode: null };
const emptyLocation: LocationFormState = { code: '', name: '', editingCode: null };
const emptyItem: ItemFormState = { id: null, name: '', unit: '', categoryId: '' };

const isItemVisibleToDonors = (item: InventoryItemRecord) =>
  Boolean(item.active) && item.category?.active !== false;

export function InventoryConfigurationPage() {
  const baseId = useId();
  const goodsTabId = `${baseId}-tab-goods`;
  const categoriesTabId = `${baseId}-tab-categories`;
  const locationsTabId = `${baseId}-tab-locations`;
  const goodsPanelId = `${baseId}-panel-goods`;
  const categoriesPanelId = `${baseId}-panel-categories`;
  const locationsPanelId = `${baseId}-panel-locations`;
  const goodsTableCaptionId = `${baseId}-goods-table-caption`;
  const categoriesTableCaptionId = `${baseId}-categories-table-caption`;
  const locationsTableCaptionId = `${baseId}-locations-table-caption`;

  const goodsTabRef = useRef<HTMLButtonElement>(null);
  const categoriesTabRef = useRef<HTMLButtonElement>(null);
  const locationsTabRef = useRef<HTMLButtonElement>(null);
  const itemNameRef = useRef<HTMLInputElement>(null);
  const catCodeRef = useRef<HTMLInputElement>(null);
  const locCodeRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<InventoryTab>('goods');
  const [itemForm, setItemForm] = useState<ItemFormState>(emptyItem);
  const [category, setCategory] = useState<CategoryFormState>(emptyCategory);
  const [location, setLocation] = useState<LocationFormState>(emptyLocation);

  const [items, setItems] = useState<InventoryItemRecord[]>([]);
  const [categories, setCategories] = useState<InventoryCategoryRecord[]>([]);
  const [locations, setLocations] = useState<InventoryLocationRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [itemSearch, setItemSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [visibilityFilter, setVisibilityFilter] = useState<VisibilityFilter>('ALL');
  const [arrangeMode, setArrangeMode] = useState<GoodsArrangeMode>('grouped');

  const [savingItem, setSavingItem] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadExisting = useCallback(async () => {
    const [itemsRes, catRes, locRes] = await Promise.all([
      adminApi.inventoryItems().catch(() => null),
      adminApi.inventoryCategories().catch(() => null),
      adminApi.inventoryLocations().catch(() => null),
    ]);
    return {
      items: Array.isArray(itemsRes?.items) ? (itemsRes.items as InventoryItemRecord[]) : [],
      categories: Array.isArray(catRes?.categories) ? (catRes.categories as InventoryCategoryRecord[]) : [],
      locations: Array.isArray(locRes?.locations) ? (locRes.locations as InventoryLocationRecord[]) : [],
    };
  }, []);

  const refreshAll = useCallback(async () => {
    const next = await loadExisting();
    setItems(next.items);
    setCategories(next.categories);
    setLocations(next.locations);
    return next;
  }, [loadExisting]);

  useEffect(() => {
    let active = true;
    loadExisting()
      .then((res) => {
        if (!active) return;
        setItems(res.items);
        setCategories(res.categories);
        setLocations(res.locations);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadExisting]);

  const activeCategories = useMemo(
    () => categories.filter((cat) => cat.active !== false),
    [categories]
  );

  const selectableCategories = useMemo(() => {
    if (!itemForm.categoryId) return activeCategories;
    const current = categories.find((cat) => cat.id === itemForm.categoryId);
    if (current && current.active === false) {
      return [current, ...activeCategories];
    }
    return activeCategories;
  }, [activeCategories, categories, itemForm.categoryId]);

  const visibleItemCount = useMemo(
    () => items.filter((entry) => isItemVisibleToDonors(entry)).length,
    [items]
  );
  const hiddenItemCount = items.length - visibleItemCount;
  const totalBatches = useMemo(
    () => locations.reduce((sum, loc) => sum + (loc._count?.batches ?? 0), 0),
    [locations]
  );

  const filteredItems = useMemo(() => {
    const query = itemSearch.trim().toLowerCase();
    return items
      .filter((entry) => {
        if (categoryFilter !== 'ALL' && entry.categoryId !== categoryFilter) return false;
        if (visibilityFilter === 'VISIBLE' && !isItemVisibleToDonors(entry)) return false;
        if (visibilityFilter === 'HIDDEN' && isItemVisibleToDonors(entry)) return false;
        if (!query) return true;
        return (
          entry.name.toLowerCase().includes(query) ||
          entry.unit.toLowerCase().includes(query) ||
          entry.sku.toLowerCase().includes(query) ||
          (entry.category?.name ?? '').toLowerCase().includes(query) ||
          (entry.category?.code ?? '').toLowerCase().includes(query)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name) || a.unit.localeCompare(b.unit));
  }, [items, itemSearch, categoryFilter, visibilityFilter]);

  const groupedItems = useMemo(() => {
    const map = new Map<
      string,
      {
        categoryId: string;
        code: string;
        name: string;
        active: boolean;
        items: InventoryItemRecord[];
      }
    >();
    for (const entry of filteredItems) {
      const key = entry.categoryId;
      const existing = map.get(key);
      if (existing) {
        existing.items.push(entry);
      } else {
        map.set(key, {
          categoryId: entry.categoryId,
          code: entry.category?.code ?? 'UNCATEGORISED',
          name: entry.category?.name ?? 'Uncategorised',
          active: entry.category?.active !== false,
          items: [entry],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [filteredItems]);

  const hasActiveGoodsFilters =
    itemSearch.trim().length > 0 || categoryFilter !== 'ALL' || visibilityFilter !== 'ALL';

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const order: InventoryTab[] = ['goods', 'categories', 'locations'];
    const refs: Record<InventoryTab, React.RefObject<HTMLButtonElement | null>> = {
      goods: goodsTabRef,
      categories: categoriesTabRef,
      locations: locationsTabRef,
    };
    const index = order.indexOf(activeTab);
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % order.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + order.length) % order.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = order.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = order[nextIndex];
    setActiveTab(nextTab);
    refs[nextTab].current?.focus();
  };

  const focusAddItem = () => {
    setActiveTab('goods');
    window.setTimeout(() => {
      itemNameRef.current?.focus();
      itemNameRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    }, 0);
  };

  const openCategoryItems = (catId: string) => {
    setCategoryFilter(catId);
    setVisibilityFilter('ALL');
    setItemSearch('');
    setActiveTab('goods');
  };

  const saveItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setSavingItem(true);
    try {
      const payload = {
        name: itemForm.name.trim(),
        unit: itemForm.unit.trim(),
        categoryId: itemForm.categoryId,
      };
      if (itemForm.id) {
        await adminApi.updateInventoryItem(itemForm.id, payload);
        setItemForm({ ...emptyItem, categoryId: itemForm.categoryId });
        await refreshAll();
        setMessage(`Accepted item "${payload.name}" (${payload.unit}) updated.`);
      } else {
        await adminApi.createInventoryItem({ ...payload, active: true });
        setItemForm({ ...emptyItem, categoryId: itemForm.categoryId });
        await refreshAll();
        setMessage(`Accepted item "${payload.name}" (${payload.unit}) added and is now selectable by donors.`);
      }
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to save accepted item.'));
    } finally {
      setSavingItem(false);
    }
  };

  const toggleItemActive = async (item: InventoryItemRecord) => {
    setError(null);
    setMessage(null);
    setBusyId(item.id);
    try {
      const nextActive = !item.active;
      await adminApi.updateInventoryItem(item.id, { active: nextActive });
      await refreshAll();
      setMessage(
        nextActive
          ? `"${item.name}" is now visible to donors and clerks.`
          : `"${item.name}" is now hidden from the donor goods list.`
      );
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to update item visibility.'));
    } finally {
      setBusyId(null);
    }
  };

  const deleteItem = async (item: InventoryItemRecord) => {
    setError(null);
    setMessage(null);
    setBusyId(item.id);
    try {
      await adminApi.deleteInventoryItem(item.id);
      if (itemForm.id === item.id) {
        setItemForm(emptyItem);
      }
      await refreshAll();
      setMessage(`Removed "${item.name}" from accepted donation goods.`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to remove accepted item.'));
    } finally {
      setBusyId(null);
    }
  };

  const startEditItem = (item: InventoryItemRecord) => {
    setError(null);
    setMessage(null);
    setItemForm({
      id: item.id,
      name: item.name,
      unit: item.unit,
      categoryId: item.categoryId,
    });
    itemNameRef.current?.focus();
    itemNameRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  };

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
      await refreshAll();
      setMessage(`Category ${code} saved and available for physical-goods intake.`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to save goods category.'));
    } finally {
      setSavingCategory(false);
    }
  };

  const toggleCategoryActive = async (entry: InventoryCategoryRecord) => {
    setError(null);
    setMessage(null);
    setBusyId(entry.id);
    try {
      const nextActive = entry.active === false;
      await adminApi.updateInventoryCategory(entry.id, { active: nextActive });
      await refreshAll();
      setMessage(
        nextActive
          ? `Category ${entry.code} enabled.`
          : `Category ${entry.code} disabled. Its items are hidden from donors until re-enabled.`
      );
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to update category status.'));
    } finally {
      setBusyId(null);
    }
  };

  const deleteCategory = async (entry: InventoryCategoryRecord) => {
    setError(null);
    setMessage(null);
    setBusyId(entry.id);
    try {
      await adminApi.deleteInventoryCategory(entry.id);
      if (itemForm.categoryId === entry.id) {
        setItemForm((prev) => ({ ...prev, categoryId: '' }));
      }
      if (categoryFilter === entry.id) {
        setCategoryFilter('ALL');
      }
      await refreshAll();
      setMessage(`Removed category ${entry.code}.`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to delete category.'));
    } finally {
      setBusyId(null);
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
      await refreshAll();
      setMessage(`Storage location ${code} saved.`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Failed to save storage location.'));
    } finally {
      setSavingLocation(false);
    }
  };

  const renderItemRow = (entry: InventoryItemRecord, showCategoryColumn: boolean) => {
    const visible = isItemVisibleToDonors(entry);
    const categoryInactive = entry.active && entry.category?.active === false;
    const batchCount = entry._count?.batches ?? 0;
    const rowBusy = busyId === entry.id;
    const isEditingThis = itemForm.id === entry.id;

    return (
      <tr
        key={entry.id}
        className={`${!visible ? 'cc-inv-row--hidden' : ''}${isEditingThis ? ' cc-inv-row--editing' : ''}`.trim() || undefined}
      >
        <th scope="row" className="cc-inv-item-cell">
          <span className="cc-inv-item-cell__name">{entry.name}</span>
          <span className="cc-inv-item-cell__sku">{entry.sku}</span>
        </th>
        {showCategoryColumn && (
          <td data-label="Category">
            <div className="cc-inv-cat-cell">
              <span>{entry.category?.name ?? 'Uncategorised'}</span>
              {entry.category && <code className="cc-inv-code">{entry.category.code}</code>}
            </div>
          </td>
        )}
        <td data-label="Unit">
          <span className="cc-inv-unit-tag">{entry.unit}</span>
        </td>
        <td data-label="Donor visibility">
          <span
            className={`cc-status-pill ${
              visible
                ? 'cc-status-pill--active'
                : categoryInactive
                  ? 'cc-status-pill--pending_verification'
                  : 'cc-inv-status--hidden'
            }`}
          >
            <span className="cc-status-pill__dot" aria-hidden="true" />
            <span>
              {visible
                ? 'Visible to donors'
                : categoryInactive
                  ? 'Paused (category off)'
                  : 'Hidden'}
            </span>
          </span>
        </td>
        <td data-label="Stock" className="cc-inv-num-cell">
          {batchCount > 0 ? (
            <strong>
              {batchCount} {batchCount === 1 ? 'batch' : 'batches'}
            </strong>
          ) : (
            <span className="cc-inv-muted">No stock</span>
          )}
        </td>
        <td data-label="Actions" className="cc-inv-actions-cell">
          <div className="cc-row-actions cc-inv-row-actions--end">
            <button
              type="button"
              className="cc-btn cc-btn--ghost cc-btn--sm"
              onClick={() => startEditItem(entry)}
              disabled={rowBusy}
            >
              <Pencil size={13} aria-hidden="true" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              className="cc-btn cc-btn--ghost cc-btn--sm"
              onClick={() => void toggleItemActive(entry)}
              disabled={rowBusy}
            >
              {entry.active ? (
                <>
                  <EyeOff size={13} aria-hidden="true" />
                  <span>Hide</span>
                </>
              ) : (
                <>
                  <Eye size={13} aria-hidden="true" />
                  <span>Show</span>
                </>
              )}
            </button>
            <button
              type="button"
              className="cc-btn cc-btn--ghost cc-btn--sm cc-btn--danger-text"
              onClick={() => void deleteItem(entry)}
              disabled={rowBusy || batchCount > 0}
              title={
                batchCount > 0
                  ? 'Items with recorded stock batches cannot be deleted; use Hide instead.'
                  : `Delete ${entry.name}`
              }
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>Delete</span>
            </button>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <main className="portal-page admin-page access-workspace inventory-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Inventory configuration</p>
          <h1>Accepted goods catalog</h1>
          <p className="cc-policy-lead">
            Configure the exact physical goods donors and clerks can select. Only active items inside active categories appear on intake forms.
          </p>
        </div>

        <button type="button" className="cc-btn cc-btn--primary" onClick={focusAddItem}>
          <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
          <span>New accepted item</span>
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

      <section className="cc-inv-kpi-strip" aria-label="Catalog summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <span className="cc-policy-stat__label">Visible to donors</span>
          <strong className="cc-policy-stat__value">{visibleItemCount}</strong>
          <p className="cc-policy-stat__sub">Selectable on donor &amp; clerk forms right now</p>
        </article>
        <article className="cc-policy-stat">
          <span className="cc-policy-stat__label">Hidden / paused</span>
          <strong className="cc-policy-stat__value">{hiddenItemCount}</strong>
          <p className="cc-policy-stat__sub">Kept for history but hidden from intake</p>
        </article>
        <article className="cc-policy-stat">
          <span className="cc-policy-stat__label">Goods categories</span>
          <strong className="cc-policy-stat__value">
            {activeCategories.length}
            <span className="cc-inv-kpi-denom"> / {categories.length}</span>
          </strong>
          <p className="cc-policy-stat__sub">Active reporting &amp; grouping buckets</p>
        </article>
        <article className="cc-policy-stat">
          <span className="cc-policy-stat__label">Storage locations</span>
          <strong className="cc-policy-stat__value">{locations.length}</strong>
          <p className="cc-policy-stat__sub">
            {totalBatches} recorded stock {totalBatches === 1 ? 'batch' : 'batches'}
          </p>
        </article>
      </section>

      <div
        role="tablist"
        aria-label="Inventory configuration sections"
        className="cc-tabs"
        onKeyDown={handleTabKeyDown}
      >
        <button
          ref={goodsTabRef}
          id={goodsTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === 'goods'}
          aria-controls={goodsPanelId}
          tabIndex={activeTab === 'goods' ? 0 : -1}
          className="cc-tab"
          onClick={() => setActiveTab('goods')}
        >
          <PackagePlus size={15} aria-hidden="true" />
          <span>Accepted goods</span>
          <span className="cc-tab__count">{items.length}</span>
        </button>
        <button
          ref={categoriesTabRef}
          id={categoriesTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === 'categories'}
          aria-controls={categoriesPanelId}
          tabIndex={activeTab === 'categories' ? 0 : -1}
          className="cc-tab"
          onClick={() => setActiveTab('categories')}
        >
          <Tag size={15} aria-hidden="true" />
          <span>Goods categories</span>
          <span className="cc-tab__count">{categories.length}</span>
        </button>
        <button
          ref={locationsTabRef}
          id={locationsTabId}
          type="button"
          role="tab"
          aria-selected={activeTab === 'locations'}
          aria-controls={locationsPanelId}
          tabIndex={activeTab === 'locations' ? 0 : -1}
          className="cc-tab"
          onClick={() => setActiveTab('locations')}
        >
          <MapPin size={15} aria-hidden="true" />
          <span>Storage locations</span>
          <span className="cc-tab__count">{locations.length}</span>
        </button>
      </div>

      {/* TAB 1: ACCEPTED DONATION GOODS */}
      <div role="tabpanel" id={goodsPanelId} aria-labelledby={goodsTabId} hidden={activeTab !== 'goods'}>
        <div className="cc-access-panel">
          <section className="cc-policy-card cc-inv-composer" aria-labelledby="goods-form-title">
            <div className="cc-inv-composer__head">
              <div>
                <h2 id="goods-form-title">
                  {itemForm.id ? 'Edit accepted item' : 'Add accepted donation item'}
                </h2>
                <p className="cc-policy-card__sub">
                  {itemForm.id
                    ? 'Update the display name, counting unit, or reporting category for this item.'
                    : 'Every active item saved here becomes immediately selectable when donors declare goods.'}
                </p>
              </div>
              <button
                type="button"
                className="cc-btn cc-btn--ghost cc-btn--sm"
                onClick={() => {
                  setActiveTab('categories');
                  window.setTimeout(() => catCodeRef.current?.focus(), 0);
                }}
              >
                <Tag size={14} aria-hidden="true" />
                <span>Manage categories</span>
              </button>
            </div>

            {activeCategories.length === 0 && !itemForm.id && (
              <div className="cc-notice cc-notice--warning" role="status">
                <TriangleAlert size={16} strokeWidth={2} aria-hidden="true" />
                <p>
                  Create or enable at least one category in the <strong>Goods categories</strong> tab before adding items.
                </p>
              </div>
            )}

            <form className="cc-inv-composer-form" aria-labelledby="goods-form-title" onSubmit={saveItem}>
              <div className="cc-inv-composer-row">
                <div className="cc-policy-field">
                  <label htmlFor="item-name">Item name</label>
                  <input
                    ref={itemNameRef}
                    id="item-name"
                    name="name"
                    type="text"
                    minLength={2}
                    maxLength={120}
                    value={itemForm.name}
                    onChange={(event) => setItemForm({ ...itemForm, name: event.target.value })}
                    placeholder="e.g. Maize flour 2kg"
                    required
                  />
                </div>

                <div className="cc-policy-field">
                  <label htmlFor="item-unit">Unit</label>
                  <input
                    id="item-unit"
                    name="unit"
                    type="text"
                    list="cc-unit-suggestions"
                    minLength={1}
                    maxLength={40}
                    value={itemForm.unit}
                    onChange={(event) => setItemForm({ ...itemForm, unit: event.target.value })}
                    placeholder="e.g. packet"
                    required
                  />
                  <datalist id="cc-unit-suggestions">
                    {COMMON_UNITS.map((unit) => (
                      <option key={unit} value={unit} />
                    ))}
                  </datalist>
                </div>

                <div className="cc-policy-field">
                  <label htmlFor="item-category">Goods category</label>
                  <select
                    id="item-category"
                    name="categoryId"
                    value={itemForm.categoryId}
                    onChange={(event) => setItemForm({ ...itemForm, categoryId: event.target.value })}
                    disabled={selectableCategories.length === 0}
                    required
                  >
                    <option value="" disabled>
                      {selectableCategories.length === 0 ? 'No active categories' : 'Select category'}
                    </option>
                    {selectableCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name} ({cat.code}){cat.active === false ? ' — inactive' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="cc-inv-composer-submit">
                  <button
                    type="submit"
                    className="cc-btn cc-btn--primary"
                    disabled={savingItem || (selectableCategories.length === 0 && !itemForm.id)}
                  >
                    {savingItem ? 'Saving…' : itemForm.id ? 'Update item' : 'Add accepted item'}
                  </button>
                  {itemForm.id && (
                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary"
                      onClick={() => setItemForm(emptyItem)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              <div className="cc-inv-unit-bar" aria-label="Quick unit presets">
                <span className="cc-inv-unit-bar__label">Common units:</span>
                {COMMON_UNITS.slice(0, 9).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    className={`cc-inv-unit-chip${itemForm.unit.trim().toLowerCase() === unit ? ' is-selected' : ''}`}
                    onClick={() => setItemForm((prev) => ({ ...prev, unit }))}
                  >
                    {unit}
                  </button>
                ))}
              </div>
            </form>
          </section>

          <div className="cc-access-toolbar cc-inv-toolbar">
            <label className="cc-access-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                aria-label="Filter accepted goods"
                value={itemSearch}
                onChange={(event) => setItemSearch(event.target.value)}
                placeholder="Search by item name, unit, SKU, or category…"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
              />
              {itemSearch && (
                <button
                  type="button"
                  className="cc-registry-search__clear"
                  aria-label="Clear search"
                  onClick={() => setItemSearch('')}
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
                <option value="ALL">All categories ({categories.length})</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name} ({cat._count?.items ?? 0})
                  </option>
                ))}
              </select>

              <div className="cc-filter-pills" role="group" aria-label="Filter by donor visibility">
                {(
                  [
                    ['ALL', `All (${items.length})`],
                    ['VISIBLE', `Visible (${visibleItemCount})`],
                    ['HIDDEN', `Hidden (${hiddenItemCount})`],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={visibilityFilter === value}
                    className={`cc-chip${visibilityFilter === value ? ' is-selected' : ''}`}
                    onClick={() => setVisibilityFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="cc-registry-pills" role="group" aria-label="Catalog arrangement">
                <button
                  type="button"
                  aria-pressed={arrangeMode === 'grouped'}
                  className={`cc-registry-pill cc-inv-mode-pill${arrangeMode === 'grouped' ? ' is-active' : ''}`}
                  onClick={() => setArrangeMode('grouped')}
                >
                  <Layers size={13} aria-hidden="true" />
                  <span>By category</span>
                </button>
                <button
                  type="button"
                  aria-pressed={arrangeMode === 'alphabetical'}
                  className={`cc-registry-pill cc-inv-mode-pill${arrangeMode === 'alphabetical' ? ' is-active' : ''}`}
                  onClick={() => setArrangeMode('alphabetical')}
                >
                  <List size={13} aria-hidden="true" />
                  <span>A–Z</span>
                </button>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="cc-policy-skeleton">Loading accepted goods catalog…</div>
          ) : items.length === 0 ? (
            <div className="cc-inv-empty-state">
              <span className="cc-inv-card__icon" aria-hidden="true">
                <Package size={20} strokeWidth={1.8} />
              </span>
              <h3>No accepted goods configured yet</h3>
              <p>
                Donors currently see an empty goods list. Add your first accepted item using the form above.
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="cc-inv-empty-state">
              <h3>No matching items</h3>
              <p>No configured goods match your current search or filters.</p>
              {hasActiveGoodsFilters && (
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  onClick={() => {
                    setItemSearch('');
                    setCategoryFilter('ALL');
                    setVisibilityFilter('ALL');
                  }}
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <div tabIndex={0} role="region" aria-labelledby={goodsTableCaptionId} className="cc-table-wrap cc-inv-table-wrap">
              <table className="cc-users-table cc-inv-table">
                <caption id={goodsTableCaptionId} className="visually-hidden">
                  Configured accepted donation goods ({filteredItems.length})
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    {arrangeMode === 'alphabetical' && <th scope="col">Category</th>}
                    <th scope="col">Unit</th>
                    <th scope="col">Donor visibility</th>
                    <th scope="col" className="cc-inv-num-col">Stock</th>
                    <th scope="col" className="cc-inv-actions-col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {arrangeMode === 'grouped'
                    ? groupedItems.map((group) => [
                        <tr key={`group-${group.categoryId}`} className="cc-inv-group-row">
                          <td colSpan={5}>
                            <div className="cc-inv-group-row__inner">
                              <div className="cc-inv-group-row__title">
                                <strong>{group.name}</strong>
                                <code className="cc-inv-code">{group.code}</code>
                                {!group.active && (
                                  <span className="cc-status-pill cc-status-pill--pending_verification">
                                    <span className="cc-status-pill__dot" aria-hidden="true" />
                                    <span>Category disabled</span>
                                  </span>
                                )}
                              </div>
                              <span className="cc-inv-group-row__count">
                                {group.items.length} {group.items.length === 1 ? 'item' : 'items'}
                              </span>
                            </div>
                          </td>
                        </tr>,
                        ...group.items.map((entry) => renderItemRow(entry, false)),
                      ])
                    : filteredItems.map((entry) => renderItemRow(entry, true))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* TAB 2: GOODS CATEGORIES */}
      <div
        role="tabpanel"
        id={categoriesPanelId}
        aria-labelledby={categoriesTabId}
        hidden={activeTab !== 'categories'}
      >
        <div className="cc-inv-split">
          <section className="cc-policy-card cc-inv-card cc-inv-split__form" aria-labelledby="cat-form-title">
            <div className="cc-inv-card__head">
              <span className="cc-inv-card__icon" aria-hidden="true">
                <Tag size={18} strokeWidth={1.9} />
              </span>
              <div>
                <h2 id="cat-form-title">
                  {category.editingCode ? `Edit ${category.editingCode}` : 'Goods categories'}
                </h2>
                <p className="cc-policy-card__sub">
                  Group physical items under standardized categories. Saving an existing code updates its details.
                </p>
              </div>
            </div>

            <form className="cc-inv-form" aria-labelledby="cat-form-title" onSubmit={createCategory}>
              <div className="cc-policy-field">
                <label htmlFor="cat-code">Category code</label>
                <span id="cat-code-hint" className="cc-policy-field__hint">
                  Uppercase letters, numbers, or underscores (e.g. PERSONAL_CARE).
                </span>
                <input
                  ref={catCodeRef}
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

              <div className="cc-inv-actions">
                <button type="submit" className="cc-btn cc-btn--primary" disabled={savingCategory}>
                  {savingCategory ? 'Saving…' : 'Save category'}
                </button>
                {category.editingCode && (
                  <button
                    type="button"
                    className="cc-btn cc-btn--secondary"
                    onClick={() => setCategory(emptyCategory)}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="cc-inv-split__table" aria-labelledby={categoriesTableCaptionId}>
            {categories.length === 0 ? (
              <div className="cc-inv-empty-state">
                <h3>No goods categories yet</h3>
                <p>Create your first category on the left so you can start adding accepted donation items.</p>
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={categoriesTableCaptionId}
                className="cc-table-wrap cc-inv-table-wrap"
              >
                <table className="cc-users-table cc-inv-table">
                  <caption id={categoriesTableCaptionId} className="visually-hidden">
                    Configured goods categories ({categories.length})
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Category</th>
                      <th scope="col" className="cc-inv-num-col">Items</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="cc-inv-actions-col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((entry) => {
                      const itemCount = entry._count?.items ?? 0;
                      const rowBusy = busyId === entry.id;
                      const inactive = entry.active === false;
                      return (
                        <tr key={entry.id} className={inactive ? 'cc-inv-row--hidden' : undefined}>
                          <th scope="row" className="cc-inv-item-cell">
                            <div className="cc-inv-cat-cell">
                              <span className="cc-inv-item-cell__name">{entry.name}</span>
                              <code className="cc-inv-code">{entry.code}</code>
                            </div>
                            {entry.description && (
                              <span className="cc-inv-item-cell__desc">{entry.description}</span>
                            )}
                          </th>
                          <td data-label="Items" className="cc-inv-num-cell">
                            {itemCount > 0 ? (
                              <button
                                type="button"
                                className="cc-inv-count-link"
                                onClick={() => openCategoryItems(entry.id)}
                                title={`View ${itemCount} ${itemCount === 1 ? 'item' : 'items'} in ${entry.name}`}
                              >
                                {itemCount} {itemCount === 1 ? 'item' : 'items'}
                              </button>
                            ) : (
                              <span className="cc-inv-muted">0 items</span>
                            )}
                          </td>
                          <td data-label="Status">
                            <span
                              className={`cc-status-pill ${
                                inactive ? 'cc-inv-status--hidden' : 'cc-status-pill--active'
                              }`}
                            >
                              <span className="cc-status-pill__dot" aria-hidden="true" />
                              <span>{inactive ? 'Disabled' : 'Active'}</span>
                            </span>
                          </td>
                          <td data-label="Actions" className="cc-inv-actions-cell">
                            <div className="cc-row-actions cc-inv-row-actions--end">
                              <button
                                type="button"
                                className="cc-btn cc-btn--ghost cc-btn--sm"
                                onClick={() => {
                                  setCategory({
                                    code: entry.code,
                                    name: entry.name,
                                    description: entry.description ?? '',
                                    editingCode: entry.code,
                                  });
                                  catCodeRef.current?.focus();
                                }}
                                disabled={rowBusy}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="cc-btn cc-btn--ghost cc-btn--sm"
                                onClick={() => void toggleCategoryActive(entry)}
                                disabled={rowBusy}
                              >
                                {inactive ? 'Enable' : 'Disable'}
                              </button>
                              <button
                                type="button"
                                className="cc-btn cc-btn--ghost cc-btn--sm cc-btn--danger-text"
                                onClick={() => void deleteCategory(entry)}
                                disabled={rowBusy || itemCount > 0}
                                title={
                                  itemCount > 0
                                    ? 'Remove or reassign items in this category before deleting it.'
                                    : `Delete category ${entry.code}`
                                }
                              >
                                Delete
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
          </section>
        </div>
      </div>

      {/* TAB 3: STORAGE LOCATIONS */}
      <div
        role="tabpanel"
        id={locationsPanelId}
        aria-labelledby={locationsTabId}
        hidden={activeTab !== 'locations'}
      >
        <div className="cc-inv-split">
          <section className="cc-policy-card cc-inv-card cc-inv-split__form" aria-labelledby="loc-form-title">
            <div className="cc-inv-card__head">
              <span className="cc-inv-card__icon" aria-hidden="true">
                <MapPin size={18} strokeWidth={1.9} />
              </span>
              <div>
                <h2 id="loc-form-title">
                  {location.editingCode ? `Edit ${location.editingCode}` : 'Storage locations'}
                </h2>
                <p className="cc-policy-card__sub">Physical stores and pharmacy bays where batches sit.</p>
              </div>
            </div>

            <form className="cc-inv-form" aria-labelledby="loc-form-title" onSubmit={createLocation}>
              <div className="cc-policy-field">
                <label htmlFor="loc-code">Location code</label>
                <span id="loc-code-hint" className="cc-policy-field__hint">
                  Uppercase code with underscores or hyphens (e.g. MAIN_STORE).
                </span>
                <input
                  ref={locCodeRef}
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

              <div className="cc-inv-actions">
                <button type="submit" className="cc-btn cc-btn--primary" disabled={savingLocation}>
                  {savingLocation ? 'Saving…' : 'Save location'}
                </button>
                {location.editingCode && (
                  <button
                    type="button"
                    className="cc-btn cc-btn--secondary"
                    onClick={() => setLocation(emptyLocation)}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </section>

          <section className="cc-inv-split__table" aria-labelledby={locationsTableCaptionId}>
            {locations.length === 0 ? (
              <div className="cc-inv-empty-state">
                <h3>No storage locations yet</h3>
                <p>Add a physical store or pharmacy bay on the left so accepted stock has a destination.</p>
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-labelledby={locationsTableCaptionId}
                className="cc-table-wrap cc-inv-table-wrap"
              >
                <table className="cc-users-table cc-inv-table">
                  <caption id={locationsTableCaptionId} className="visually-hidden">
                    Configured storage locations ({locations.length})
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Location</th>
                      <th scope="col" className="cc-inv-num-col">Stock batches</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="cc-inv-actions-col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {locations.map((entry) => {
                      const batchCount = entry._count?.batches ?? 0;
                      return (
                        <tr key={entry.id}>
                          <th scope="row" className="cc-inv-item-cell">
                            <div className="cc-inv-cat-cell">
                              <span className="cc-inv-item-cell__name">{entry.name}</span>
                              <code className="cc-inv-code">{entry.code}</code>
                            </div>
                          </th>
                          <td data-label="Stock batches" className="cc-inv-num-cell">
                            {batchCount > 0 ? (
                              <strong>
                                {batchCount} {batchCount === 1 ? 'batch' : 'batches'}
                              </strong>
                            ) : (
                              <span className="cc-inv-muted">0 batches</span>
                            )}
                          </td>
                          <td data-label="Status">
                            <span className="cc-status-pill cc-status-pill--active">
                              <span className="cc-status-pill__dot" aria-hidden="true" />
                              <span>{entry.active === false ? 'Inactive' : 'Active'}</span>
                            </span>
                          </td>
                          <td data-label="Actions" className="cc-inv-actions-cell">
                            <div className="cc-row-actions cc-inv-row-actions--end">
                              <button
                                type="button"
                                className="cc-btn cc-btn--ghost cc-btn--sm"
                                onClick={() => {
                                  setLocation({
                                    code: entry.code,
                                    name: entry.name,
                                    editingCode: entry.code,
                                  });
                                  locCodeRef.current?.focus();
                                }}
                              >
                                Edit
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
          </section>
        </div>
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
