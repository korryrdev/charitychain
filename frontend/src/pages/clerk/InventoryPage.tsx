import { useEffect, useState } from 'react';
import { Pagination } from '../../components/common/Pagination';
import { inventoryApi } from '../../features/inventory/services/inventory.api';
import {
  InventoryTable,
  type InventoryBatchSummary,
  type InventoryThresholds,
} from '../../features/inventory/components/InventoryTable';
import {
  BatchInspector,
  type InventoryBatchDetail,
} from '../../features/inventory/components/BatchInspector';
import {
  StockMovementForm,
  type StockMovementAdjustment,
} from '../../features/inventory/components/StockMovementForm';
import { StockVarianceAlert } from '../../features/inventory/components/StockVarianceAlert';
import { getErrorMessage } from '../../services/errorMapper';

interface InventoryListResponse {
  items?: InventoryBatchSummary[];
  total?: number;
  thresholds?: InventoryThresholds;
}

const PAGE_SIZE = 20;

export function InventoryPage() {
  const [items, setItems] = useState<InventoryBatchSummary[]>([]);
  const [selected, setSelected] = useState<InventoryBatchDetail | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('');
  const [expiring, setExpiring] = useState(false);
  const [lowStock, setLowStock] = useState(false);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [thresholds, setThresholds] = useState<InventoryThresholds | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [resolvedKey, setResolvedKey] = useState('');

  const requestKey = `${debounced}:${status}:${expiring}:${lowStock}:${page}:${reloadKey}`;
  const loading = resolvedKey !== requestKey;
  const load = () => setReloadKey((key) => key + 1);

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
      .list({
        pageSize: PAGE_SIZE,
        page,
        search: debounced,
        status,
        ...(expiring ? { expiring: 'true' } : {}),
        ...(lowStock ? { lowStock: 'true' } : {}),
      })
      .then((response) => {
        if (cancelled) return;
        const result = response as InventoryListResponse;
        setItems(result.items ?? []);
        setTotal(result.total ?? 0);
        if (result.thresholds) setThresholds(result.thresholds);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setMessage(getErrorMessage(cause, 'Failed to load inventory batches.'));
      })
      .finally(() => {
        if (!cancelled) setResolvedKey(requestKey);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, status, expiring, lowStock, page, requestKey]);

  const select = async (batch: InventoryBatchSummary) => {
    try {
      setSelected((await inventoryApi.get(batch.id)).batch as InventoryBatchDetail);
    } catch (cause: unknown) {
      setMessage(getErrorMessage(cause, 'Failed to load batch details.'));
    }
  };

  const adjust = async (payload: StockMovementAdjustment) => {
    if (!selected?.id) return;
    setPending(true);
    try {
      const { batch } = await inventoryApi.adjust(selected.id, { ...payload });
      setSelected(batch as InventoryBatchDetail);
      setMessage('Adjustment recorded with its reason and reference.');
      load();
    } catch (cause: unknown) {
      setMessage(getErrorMessage(cause, 'Failed to record adjustment.'));
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="portal-page clerk-page access-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Inventory control</p>
          <h1>Available, reserved, and expiring stock.</h1>
          <p className="cc-policy-lead">
            Inspect active batch balances, monitor expiry windows, and record audited stock adjustments.
          </p>
        </div>
      </header>
      <StockVarianceAlert message={message} />
      <div className="inventory-layout">
        <section aria-busy={loading}>
          <div className="clerk-filters">
            <label className="clerk-search">
              <span className="sr-only">Search stock</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by item or batch number"
              />
            </label>
            <label>
              Status
              <select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">All</option>
                <option value="AVAILABLE">Available</option>
                <option value="RESERVED">Reserved</option>
                <option value="DEPLETED">Depleted</option>
                <option value="EXPIRED">Expired</option>
                <option value="QUARANTINED">Quarantined</option>
                <option value="DISPOSED">Disposed</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={expiring}
                onChange={(event) => {
                  setExpiring(event.target.checked);
                  setPage(1);
                }}
              />
              Expiring soon
            </label>
            <label>
              <input
                type="checkbox"
                checked={lowStock}
                onChange={(event) => {
                  setLowStock(event.target.checked);
                  setPage(1);
                }}
              />
              Low stock
            </label>
          </div>
          <InventoryTable items={items} onSelect={select} thresholds={thresholds} />
          <Pagination page={page} pageCount={Math.max(1, Math.ceil(total / PAGE_SIZE))} onPageChange={setPage} />
        </section>
        <aside>
          <BatchInspector batch={selected} />
          <StockMovementForm batch={selected} onSubmit={adjust} pending={pending} />
        </aside>
      </div>
    </main>
  );
}
