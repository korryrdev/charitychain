import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClerkLiveStatusBar } from '../clerk/components/ClerkLiveStatusBar';
import { api } from '@/lib/api';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  History,
  PackageCheck,
  RefreshCw,
  Search,
  Send,
  Tag,
  X,
} from 'lucide-react';
import type { CaseRecord } from '@/types';

interface InKindItem {
  id: string;
  receiptCode: string;
  category: string;
  quantity: number;
  remainingQuantity: number;
  loggedAt: string;
  donorLabel: string;
}

interface InventoryCategoryOption {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  active?: boolean;
}

type ItemCondition = 'NEW' | 'GOOD' | 'FAIR' | 'USABLE';
type PharmacyTab = 'INTAKE' | 'INVENTORY';
type StockFilter = 'ALL' | 'AVAILABLE' | 'EXHAUSTED';

const CONDITIONS: ReadonlyArray<{ label: string; value: ItemCondition }> = [
  { label: 'New / Sealed', value: 'NEW' },
  { label: 'Good / Lightly used', value: 'GOOD' },
  { label: 'Fair condition', value: 'FAIR' },
  { label: 'Usable', value: 'USABLE' },
];

const CUSTOM_CATEGORY_VALUE = '__CUSTOM__';

export const PharmacyItemPage: React.FC = () => {
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const [activeTab, setActiveTab] = useState<PharmacyTab>('INTAKE');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [customCategory, setCustomCategory] = useState('');
  const [itemName, setItemName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [condition, setCondition] = useState<ItemCondition>('GOOD');
  const [donorLabel, setDonorLabel] = useState('');
  const [justLogged, setJustLogged] = useState<{
    receiptCode: string;
    category: string;
    itemName: string;
    quantity: number;
  } | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: 'error' | 'ok'; text: string } | null>(
    null
  );

  const [stockFilter, setStockFilter] = useState<StockFilter>('ALL');
  const [stockQuery, setStockQuery] = useState('');

  const [issueModalItem, setIssueModalItem] = useState<InKindItem | null>(null);
  const [issueQuantity, setIssueQuantity] = useState('1');
  const [targetCaseRef, setTargetCaseRef] = useState('');
  const [issueNotes, setIssueNotes] = useState('');
  const [issueError, setIssueError] = useState<string | null>(null);

  const {
    data: inventory = [],
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery<InKindItem[]>({
    queryKey: ['inventory-items'],
    queryFn: () => api.getInKindItems(),
  });

  const {
    data: categoriesData = [],
    isLoading: categoriesLoading,
    refetch: refetchCategories,
  } = useQuery<InventoryCategoryOption[]>({
    queryKey: ['inventory-categories'],
    queryFn: async () => {
      try {
        return await api.getInventoryCategories();
      } catch {
        return [];
      }
    },
  });

  const { data: blockchainStatus = null, refetch: refetchBlockchainStatus } = useQuery({
    queryKey: ['blockchain-status'],
    queryFn: () => api.getBlockchainStatus(),
    retry: false,
  });

  const { data: availableCases = [] } = useQuery<CaseRecord[]>({
    queryKey: ['pharmacy-cases-lookup'],
    enabled: Boolean(issueModalItem),
    retry: false,
    queryFn: async () => {
      try {
        const items = await api.getCases();
        return items.filter((c) => ['APPROVED', 'AUTHORIZED', 'DISBURSED'].includes(c.state));
      } catch {
        return [];
      }
    },
  });

  const activeCategories = useMemo(
    () => categoriesData.filter((c) => c.active !== false && c.name.trim().length > 0),
    [categoriesData]
  );

  const effectiveSelectedCategory =
    selectedCategory === CUSTOM_CATEGORY_VALUE ||
    activeCategories.some((c) => c.name === selectedCategory)
      ? selectedCategory
      : (activeCategories[0]?.name ?? '');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (issueModalItem) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [issueModalItem]);

  const closeIssueDialog = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
    setIssueModalItem(null);
    setIssueError(null);
    setTargetCaseRef('');
    setIssueNotes('');
    setIssueQuantity('1');
  };

  const handleDialogClose = () => {
    const dialog = dialogRef.current;
    if (dialog) {
      dialog.returnValue = '';
    }
    setIssueModalItem(null);
    setIssueError(null);
  };

  const stats = useMemo(() => {
    const totalReceived = inventory.reduce((sum, i) => sum + Number(i.quantity || 0), 0);
    const totalAvailable = inventory.reduce((sum, i) => sum + Number(i.remainingQuantity || 0), 0);
    const activeLots = inventory.filter((i) => i.remainingQuantity > 0).length;
    return {
      totalLots: inventory.length,
      totalReceived,
      totalAvailable,
      activeLots,
    };
  }, [inventory]);

  const filteredInventory = useMemo(() => {
    const q = stockQuery.trim().toLowerCase();
    return inventory.filter((item) => {
      if (stockFilter === 'AVAILABLE' && item.remainingQuantity <= 0) return false;
      if (stockFilter === 'EXHAUSTED' && item.remainingQuantity > 0) return false;
      if (!q) return true;
      return (
        item.receiptCode.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.donorLabel.toLowerCase().includes(q)
      );
    });
  }, [inventory, stockFilter, stockQuery]);

  const usingCustomCategory =
    activeCategories.length === 0 || effectiveSelectedCategory === CUSTOM_CATEGORY_VALUE;

  const resolvedCategory = usingCustomCategory
    ? customCategory.trim()
    : effectiveSelectedCategory.trim();

  const registerMutation = useMutation({
    mutationFn: (data: {
      category: string;
      itemName: string;
      quantity: number;
      condition: ItemCondition;
      donorLabel?: string;
    }) => api.registerInKindItem(data),
    onSuccess: (res, variables) => {
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
      queryClient.invalidateQueries({ queryKey: ['fund-flow-graph'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-categories'] });
      const receiptCode = String(res?.lot?.receiptCode || '');
      setJustLogged(
        receiptCode
          ? {
              receiptCode,
              category: variables.category,
              itemName: variables.itemName,
              quantity: variables.quantity,
            }
          : null
      );
      setActionMessage({
        type: 'ok',
        text: receiptCode
          ? `Logged ${variables.quantity} unit(s) of ${variables.itemName} under lot ${receiptCode}.`
          : `Logged ${variables.quantity} unit(s) of ${variables.itemName}.`,
      });
      setItemName('');
      setQuantity('');
      setDonorLabel('');
      if (usingCustomCategory && activeCategories.length > 0) {
        setCustomCategory('');
      }
    },
    onError: (err: unknown) => {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to record in-kind item donation.',
      });
    },
  });

  const issueMutation = useMutation({
    mutationFn: (data: {
      receiptCode: string;
      caseNumber: string;
      quantity: number;
      notes?: string;
    }) => api.issueInKindStock(data.receiptCode, data.caseNumber, data.quantity, data.notes),
    onSuccess: (res, variables) => {
      queryClient.invalidateQueries({ queryKey: ['inventory-items'] });
      queryClient.invalidateQueries({ queryKey: ['fund-flow-graph'] });
      const targetLabel = res?.caseNumber || variables.caseNumber;
      setActionMessage({
        type: 'ok',
        text: `Issued ${variables.quantity} unit(s) from ${variables.receiptCode} to case ${targetLabel}.`,
      });
      closeIssueDialog();
    },
    onError: (err: unknown) => {
      setIssueError(err instanceof Error ? err.message : 'Failed to issue item stock.');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActionMessage(null);

    if (resolvedCategory.length < 2) {
      setActionMessage({
        type: 'error',
        text: 'Select or enter an item category (at least 2 characters).',
      });
      return;
    }

    const trimmedName = itemName.trim();
    if (trimmedName.length < 2) {
      setActionMessage({
        type: 'error',
        text: 'Enter the item name or description (at least 2 characters).',
      });
      return;
    }

    const qty = parseInt(quantity, 10);
    if (!Number.isInteger(qty) || qty <= 0) {
      setActionMessage({
        type: 'error',
        text: 'Enter a whole quantity greater than zero.',
      });
      return;
    }

    registerMutation.mutate({
      category: resolvedCategory,
      itemName: trimmedName,
      quantity: qty,
      condition,
      donorLabel: donorLabel.trim() || undefined,
    });
  };

  const handleIssueStock = (e: React.FormEvent) => {
    e.preventDefault();
    setIssueError(null);
    if (!issueModalItem) return;

    const qtyToIssue = parseInt(issueQuantity, 10);
    if (!Number.isInteger(qtyToIssue) || qtyToIssue <= 0) {
      setIssueError('Enter a whole quantity greater than zero.');
      return;
    }
    if (qtyToIssue > issueModalItem.remainingQuantity) {
      setIssueError(
        `Issue quantity cannot exceed available stock (${issueModalItem.remainingQuantity} unit(s)).`
      );
      return;
    }
    if (!targetCaseRef.trim()) {
      setIssueError('Enter or select a target student case number or ID.');
      return;
    }

    issueMutation.mutate({
      receiptCode: issueModalItem.receiptCode,
      caseNumber: targetCaseRef.trim(),
      quantity: qtyToIssue,
      notes: issueNotes.trim() || undefined,
    });
  };

  const handleRefresh = () => {
    void refetch();
    void refetchCategories();
    void refetchBlockchainStatus();
  };

  const chainConnected = Boolean(
    blockchainStatus?.enabled &&
      blockchainStatus?.contracts?.donationLedger &&
      blockchainStatus?.onChain?.reachable
  );
  const chainStatusText = blockchainStatus
    ? chainConnected
      ? `On-chain ${blockchainStatus.network} (DonationLedger active)`
      : blockchainStatus.enabled
        ? `${blockchainStatus.network} configured · RPC offline`
        : `Local DB ledger (${blockchainStatus.network} anchoring off)`
    : null;

  return (
    <div className="access-workspace pharmacy-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">In-kind & pharmacy</p>
          <h1>Pharmacy & inventory</h1>
          <p className="cc-policy-lead">
            Log physical item drop-offs into traceable lots, monitor available stock, and issue units directly to verified student cases.
          </p>
        </div>

        <button
          type="button"
          className="cc-btn cc-btn--secondary cc-btn--sm"
          onClick={handleRefresh}
          disabled={isFetching}
        >
          <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
          <span>{isFetching ? 'Refreshing…' : 'Refresh'}</span>
        </button>
      </header>

      <ClerkLiveStatusBar
        summary={`${stats.totalAvailable.toLocaleString()} units available · ${stats.totalLots} lot${stats.totalLots === 1 ? '' : 's'} · ${activeCategories.length} categor${activeCategories.length === 1 ? 'y' : 'ies'}`}
        statusText={chainStatusText}
        connectedOverride={chainConnected}
        syncing={isFetching}
        onRefresh={handleRefresh}
        refreshLabel="Sync stock & ledger"
      />

      {actionMessage && (
        <div
          role={actionMessage.type === 'error' ? 'alert' : 'status'}
          className={`cc-notice ${actionMessage.type === 'error' ? 'cc-notice--danger' : 'cc-notice--success'} cc-access-banner`}
        >
          {actionMessage.type === 'error' ? (
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          )}
          <p>{actionMessage.text}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss notice"
            onClick={() => setActionMessage(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {justLogged && (
        <section className="cc-pharmacy-receipt" aria-label="Latest logged lot receipt">
          <div className="cc-pharmacy-receipt__body">
            <span className="cc-pharmacy-receipt__icon" aria-hidden="true">
              <CheckCircle2 size={20} strokeWidth={2} />
            </span>
            <div>
              <p className="cc-pharmacy-receipt__label">Item lot receipt code</p>
              <strong className="cc-pharmacy-receipt__code">{justLogged.receiptCode}</strong>
              <p className="cc-pharmacy-receipt__meta">
                {justLogged.quantity} unit(s) · {justLogged.itemName} ({justLogged.category})
              </p>
            </div>
          </div>

          <div className="cc-pharmacy-receipt__actions">
            <Link
              to={`/trace?receipt=${encodeURIComponent(justLogged.receiptCode)}`}
              className="cc-btn cc-btn--primary cc-btn--sm"
            >
              <span>Trace on public ledger</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <button
              type="button"
              className="cc-icon-btn"
              aria-label="Dismiss receipt"
              onClick={() => setJustLogged(null)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      <section className="cc-policy-summary" aria-label="Inventory summary">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Available stock</span>
            <Boxes size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {stats.totalAvailable.toLocaleString()} units
          </strong>
          <p className="cc-policy-stat__sub">
            {stats.activeLots} active {stats.activeLots === 1 ? 'lot' : 'lots'} ready to issue
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Logged lots</span>
            <PackageCheck size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{stats.totalLots}</strong>
          <p className="cc-policy-stat__sub">
            {stats.totalReceived.toLocaleString()} total units received
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Configured categories</span>
            <Tag size={16} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {categoriesLoading ? '…' : activeCategories.length}
          </strong>
          <p className="cc-policy-stat__sub">
            Synced live from inventory setup
          </p>
        </article>
      </section>

      <div className="cc-tabs" role="tablist" aria-label="Pharmacy inventory views">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'INTAKE'}
          className="cc-tab"
          onClick={() => setActiveTab('INTAKE')}
        >
          <Tag size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Quick intake</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'INVENTORY'}
          className="cc-tab"
          onClick={() => setActiveTab('INVENTORY')}
        >
          <Boxes size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Stock & case issuing</span>
          {stats.activeLots > 0 && <span className="cc-tab__count">{stats.activeLots}</span>}
        </button>
      </div>

      {activeTab === 'INTAKE' && (
        <div className="cc-bank-layout cc-pharmacy-layout">
          <section className="cc-policy-card cc-bank-form-card" aria-labelledby="log-item-title">
            <div>
              <h2 id="log-item-title">Log in-kind item</h2>
              <p className="cc-policy-card__sub">
                Record received supplies to mint an ITM lot and receipt code for public tracing.
              </p>
            </div>

            <form
              noValidate
              onSubmit={handleSubmit}
              className="cc-inv-form"
              aria-labelledby="log-item-title"
            >
              {activeCategories.length > 0 && activeCategories.length <= 5 ? (
                <fieldset className="cc-pharmacy-fieldset">
                  <legend>Item category</legend>
                  <div className="cc-pharmacy-radio-grid">
                    {activeCategories.map((cat) => {
                      const checked = effectiveSelectedCategory === cat.name;
                      return (
                        <label
                          key={cat.id}
                          className={`cc-pharmacy-radio${checked ? ' is-selected' : ''}`}
                        >
                          <input
                            type="radio"
                            name="categoryChoice"
                            value={cat.name}
                            checked={checked}
                            onChange={() => setSelectedCategory(cat.name)}
                          />
                          <span>{cat.name}</span>
                        </label>
                      );
                    })}
                    <label
                      className={`cc-pharmacy-radio${effectiveSelectedCategory === CUSTOM_CATEGORY_VALUE ? ' is-selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="categoryChoice"
                        value={CUSTOM_CATEGORY_VALUE}
                        checked={effectiveSelectedCategory === CUSTOM_CATEGORY_VALUE}
                        onChange={() => setSelectedCategory(CUSTOM_CATEGORY_VALUE)}
                      />
                      <span>Other / new category</span>
                    </label>
                  </div>
                </fieldset>
              ) : activeCategories.length > 5 ? (
                <div className="cc-policy-field">
                  <label htmlFor="pharmacy-category-select">Item category</label>
                  <select
                    id="pharmacy-category-select"
                    name="categoryChoice"
                    value={effectiveSelectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                  >
                    {activeCategories.map((cat) => (
                      <option key={cat.id} value={cat.name}>
                        {cat.name}
                      </option>
                    ))}
                    <option value={CUSTOM_CATEGORY_VALUE}>Other / new category…</option>
                  </select>
                </div>
              ) : null}

              {usingCustomCategory && (
                <div className="cc-policy-field">
                  <label htmlFor="pharmacy-category-custom">
                    {activeCategories.length > 0 ? 'New category name' : 'Item category'}
                  </label>
                  <span id="pharmacy-category-hint" className="cc-policy-field__hint">
                    Categories configured in Inventory setup appear automatically; entering a new category creates it on intake.
                  </span>
                  <input
                    id="pharmacy-category-custom"
                    name="category"
                    type="text"
                    placeholder="Enter category name"
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    aria-describedby="pharmacy-category-hint"
                    required
                  />
                </div>
              )}

              <div className="cc-policy-field">
                <label htmlFor="pharmacy-item-name">Item name / description</label>
                <input
                  id="pharmacy-item-name"
                  name="itemName"
                  type="text"
                  placeholder="Enter item name"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  required
                />
              </div>

              <div className="cc-policy-grid">
                <div className="cc-policy-field">
                  <label htmlFor="pharmacy-qty">Quantity (units)</label>
                  <input
                    id="pharmacy-qty"
                    name="quantity"
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    placeholder="0"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    required
                  />
                </div>

                <div className="cc-policy-field">
                  <label htmlFor="pharmacy-condition">Physical condition</label>
                  <select
                    id="pharmacy-condition"
                    name="condition"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as ItemCondition)}
                  >
                    {CONDITIONS.map((cond) => (
                      <option key={cond.value} value={cond.value}>
                        {cond.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="cc-policy-field">
                <label htmlFor="pharmacy-donor">Donor name or label (optional)</label>
                <span id="pharmacy-donor-hint" className="cc-policy-field__hint">
                  Leave blank to log as an anonymous walk-in drop-off.
                </span>
                <input
                  id="pharmacy-donor"
                  name="donorLabel"
                  type="text"
                  placeholder="Name or walk-in label"
                  value={donorLabel}
                  onChange={(e) => setDonorLabel(e.target.value)}
                  aria-describedby="pharmacy-donor-hint"
                />
              </div>

              <button
                type="submit"
                className="cc-btn cc-btn--primary cc-btn--block"
                disabled={registerMutation.isPending}
              >
                <PackageCheck size={16} strokeWidth={2} aria-hidden="true" />
                <span>
                  {registerMutation.isPending
                    ? 'Recording lot…'
                    : 'Log & anchor item lot'}
                </span>
              </button>
            </form>
          </section>

          <section className="cc-policy-card cc-bank-queue-card" aria-labelledby="recent-drops-title">
            <div className="cc-policy-card__head">
              <div>
                <h2 id="recent-drops-title">Recent drop-offs</h2>
                <p className="cc-policy-card__sub">
                  Latest recorded in-kind lots synced from the ledger.
                </p>
              </div>
              {inventory.length > 0 && (
                <button
                  type="button"
                  className="cc-btn cc-btn--ghost cc-btn--sm"
                  onClick={() => setActiveTab('INVENTORY')}
                >
                  <span>View all stock</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              )}
            </div>

            {isLoading ? (
              <p className="cc-registry-muted">Loading recent drop-offs…</p>
            ) : isError ? (
              <div className="cc-notice cc-notice--danger" role="alert">
                <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
                <p>
                  {error instanceof Error
                    ? error.message
                    : 'Unable to load inventory lots from the backend.'}
                </p>
              </div>
            ) : inventory.length === 0 ? (
              <div className="cc-cases-empty">
                <span className="cc-empty__icon" aria-hidden="true">
                  <History size={22} strokeWidth={1.6} />
                </span>
                <h3>No in-kind items logged yet</h3>
                <p>
                  Record a physical drop-off on the left to generate a traceable receipt code and make stock available for student cases.
                </p>
              </div>
            ) : (
              <ul className="cc-bank-list">
                {inventory.slice(0, 6).map((item) => (
                  <li key={item.id} className="cc-bank-item">
                    <div className="cc-bank-item__info">
                      <div className="cc-bank-item__top">
                        <strong className="cc-cases-ref">{item.receiptCode}</strong>
                        <span
                          className={`cc-bank-status ${item.remainingQuantity > 0 ? 'is-verified' : 'is-exhausted'}`}
                        >
                          {item.remainingQuantity > 0
                            ? `${item.remainingQuantity} left`
                            : 'Exhausted'}
                        </span>
                      </div>
                      <p className="cc-bank-item__meta">
                        <strong>{item.category}</strong>
                        {item.loggedAt && (
                          <>
                            {' · '}
                            {new Date(item.loggedAt).toLocaleDateString()}
                          </>
                        )}
                      </p>
                    </div>

                    <div className="cc-bank-item__right">
                      <span className="cc-bank-amount">{item.quantity} units</span>
                      {item.remainingQuantity > 0 && (
                        <button
                          type="button"
                          className="cc-btn cc-btn--secondary cc-btn--sm"
                          onClick={() => {
                            setIssueModalItem(item);
                            setIssueQuantity('1');
                            setIssueError(null);
                          }}
                        >
                          <Send size={14} aria-hidden="true" />
                          <span>Issue</span>
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {activeTab === 'INVENTORY' && (
        <section className="cc-policy-card" aria-labelledby="stock-ledger-title">
          <div className="cc-policy-card__head">
            <div>
              <h2 id="stock-ledger-title">Available stock & issuing</h2>
              <p className="cc-policy-card__sub">
                Allocate available ITM lot balances FIFO to approved student cases.
              </p>
            </div>

            <search className="cc-pharmacy-toolbar">
              <div className="cc-pharmacy-search">
                <Search size={15} aria-hidden="true" />
                <label htmlFor="pharmacy-stock-search" className="cc-sr-only">
                  Search lots by receipt code or category
                </label>
                <input
                  id="pharmacy-stock-search"
                  type="search"
                  placeholder="Filter by receipt or category"
                  value={stockQuery}
                  onChange={(e) => setStockQuery(e.target.value)}
                />
              </div>

              <div className="cc-registry-pills" role="group" aria-label="Filter stock by availability">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'AVAILABLE', label: 'In stock' },
                    { id: 'EXHAUSTED', label: 'Exhausted' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`cc-registry-pill${stockFilter === opt.id ? ' is-active' : ''}`}
                    aria-pressed={stockFilter === opt.id}
                    onClick={() => setStockFilter(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </search>
          </div>

          {isLoading ? (
            <p className="cc-registry-muted">Loading inventory stock…</p>
          ) : isError ? (
            <div className="cc-notice cc-notice--danger" role="alert">
              <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
              <p>
                {error instanceof Error
                  ? error.message
                  : 'Unable to load inventory stock from the backend.'}
              </p>
            </div>
          ) : filteredInventory.length === 0 ? (
            <div className="cc-cases-empty">
              <span className="cc-empty__icon" aria-hidden="true">
                <Boxes size={22} strokeWidth={1.6} />
              </span>
              <h3>
                {inventory.length === 0
                  ? 'No stock lots available'
                  : 'No stock lots match your filter'}
              </h3>
              <p>
                {inventory.length === 0
                  ? 'Log an in-kind item drop-off in Quick intake to populate stock.'
                  : 'Clear the search box or switch back to All to inspect every lot.'}
              </p>
            </div>
          ) : (
            <div className="cc-pharmacy-table-wrap">
              <table className="cc-pharmacy-table">
                <thead>
                  <tr>
                    <th scope="col">Lot receipt</th>
                    <th scope="col">Category</th>
                    <th scope="col">Received</th>
                    <th scope="col">Available</th>
                    <th scope="col">Logged</th>
                    <th scope="col" className="is-right">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInventory.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <strong className="cc-cases-ref">{item.receiptCode}</strong>
                      </td>
                      <td>{item.category}</td>
                      <td className="cc-pharmacy-num">{item.quantity} units</td>
                      <td>
                        <span
                          className={`cc-bank-status ${item.remainingQuantity > 0 ? 'is-verified' : 'is-exhausted'}`}
                        >
                          {item.remainingQuantity} units left
                        </span>
                      </td>
                      <td className="cc-pharmacy-muted">
                        {item.loggedAt ? new Date(item.loggedAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="is-right">
                        <button
                          type="button"
                          className="cc-btn cc-btn--secondary cc-btn--sm"
                          disabled={item.remainingQuantity <= 0}
                          onClick={() => {
                            setIssueModalItem(item);
                            setIssueQuantity('1');
                            setIssueError(null);
                          }}
                        >
                          <Send size={14} aria-hidden="true" />
                          <span>Issue to case</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <dialog
        ref={dialogRef}
        className="cc-pharmacy-dialog"
        aria-labelledby="issue-dialog-title"
        onClose={handleDialogClose}
        {...({ closedby: 'any' } as Record<string, string>)}
      >
        {issueModalItem && (
          <div className="cc-pharmacy-dialog__panel">
            <header className="cc-pharmacy-dialog__head">
              <div>
                <h1 id="issue-dialog-title">Issue items to student case</h1>
                <p className="cc-policy-card__sub">
                  Lot <strong className="cc-cases-ref">{issueModalItem.receiptCode}</strong> ·{' '}
                  {issueModalItem.category}
                </p>
              </div>
              <button
                type="button"
                className="cc-icon-btn"
                aria-label="Close issue dialog"
                onClick={closeIssueDialog}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </header>

            <form
              noValidate
              onSubmit={handleIssueStock}
              className="cc-inv-form"
              aria-labelledby="issue-dialog-title"
            >
              <div className="cc-pharmacy-dialog__meta">
                <span>Available balance</span>
                <strong>{issueModalItem.remainingQuantity} units</strong>
              </div>

              {issueError && (
                <div role="alert" className="cc-notice cc-notice--danger">
                  <AlertTriangle size={16} strokeWidth={2} aria-hidden="true" />
                  <p>{issueError}</p>
                </div>
              )}

              <div className="cc-policy-field">
                <label htmlFor="issue-case-ref">Target case number or ID</label>
                <input
                  id="issue-case-ref"
                  name="caseId"
                  type="text"
                  list={availableCases.length > 0 ? 'pharmacy-case-options' : undefined}
                  autoFocus
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="Enter case number or ID"
                  value={targetCaseRef}
                  onChange={(e) => {
                    setTargetCaseRef(e.target.value);
                    if (issueError) setIssueError(null);
                  }}
                  required
                />
                {availableCases.length > 0 && (
                  <datalist id="pharmacy-case-options">
                    {availableCases.map((c) => (
                      <option key={c.id} value={c.caseNumber}>
                        {c.caseNumber} ({c.needCategory} · {c.state})
                      </option>
                    ))}
                  </datalist>
                )}
              </div>

              <div className="cc-policy-field">
                <label htmlFor="issue-qty">Quantity to issue</label>
                <input
                  id="issue-qty"
                  name="quantity"
                  type="number"
                  min={1}
                  max={issueModalItem.remainingQuantity}
                  step={1}
                  inputMode="numeric"
                  value={issueQuantity}
                  onChange={(e) => {
                    setIssueQuantity(e.target.value);
                    if (issueError) setIssueError(null);
                  }}
                  required
                />
              </div>

              <div className="cc-policy-field">
                <label htmlFor="issue-notes">Handover notes (optional)</label>
                <textarea
                  id="issue-notes"
                  name="notes"
                  rows={2}
                  placeholder="Optional issuance note for the case timeline"
                  value={issueNotes}
                  onChange={(e) => setIssueNotes(e.target.value)}
                />
              </div>

              <div className="cc-pharmacy-dialog__actions">
                <button
                  type="button"
                  className="cc-btn cc-btn--secondary cc-btn--sm"
                  onClick={closeIssueDialog}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="cc-btn cc-btn--primary cc-btn--sm"
                  disabled={issueMutation.isPending}
                >
                  {issueMutation.isPending ? 'Recording…' : 'Record distribution'}
                </button>
              </div>
            </form>
          </div>
        )}
      </dialog>
    </div>
  );
};
