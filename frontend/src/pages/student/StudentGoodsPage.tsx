import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  History,
  Package,
  RefreshCw,
  ShoppingBasket,
} from 'lucide-react';
import { goodsCollectionApi } from '../../features/goodsCollection/services/goodsCollection.api';
import {
  AllowanceSummary,
  type GoodsCollectionOverview,
} from '../../features/goodsCollection/components/AllowanceSummary';
import {
  CollectionConfirmation,
  type GoodsCollectionRecord,
} from '../../features/goodsCollection/components/CollectionConfirmation';
import type { GoodsStockItem } from '../../features/goodsCollection/components/GoodsSelector';
import { getErrorMessage } from '../../services/errorMapper';

type StudentGoodsOverview = GoodsCollectionOverview & {
  stock: GoodsStockItem[];
  lastSyncedAt?: string;
  [key: string]: any;
};

export function StudentGoodsPage() {
  const queryClient = useQueryClient();

  const overviewQuery = useQuery<StudentGoodsOverview>({
    queryKey: ['student-goods-overview'],
    queryFn: async () => (await goodsCollectionApi.overview()) as StudentGoodsOverview,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  const historyQuery = useQuery<{ items?: Array<GoodsCollectionRecord & Record<string, any>> }>({
    queryKey: ['student-goods-collections'],
    queryFn: async () =>
      (await goodsCollectionApi.mine()) as {
        items?: Array<GoodsCollectionRecord & Record<string, any>>;
      },
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  const refreshAll = () => {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: ['student-goods-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['student-goods-collections'] }),
    ]);
  };

  const isSyncing = overviewQuery.isFetching || historyQuery.isFetching;

  if (overviewQuery.isError) {
    return (
      <section className="portal-page student-page student-workspace student-goods-page">
        <div role="alert" className="cc-notice cc-notice--danger cc-student-alert">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <div className="cc-student-alert__body">
            <strong>Unable to load goods allowance</strong>
            <p>{getErrorMessage(overviewQuery.error, 'Unable to load goods allowance.')}</p>
          </div>
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={refreshAll}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      </section>
    );
  }

  if (overviewQuery.isLoading || !overviewQuery.data) {
    return (
      <section className="portal-page student-page student-workspace student-goods-page">
        <p className="loading-state" role="status">
          Loading your live goods allowance and collection desk inventory…
        </p>
      </section>
    );
  }

  const overview = overviewQuery.data;
  const collections = historyQuery.data?.items ?? [];
  const active = collections.find((item) =>
    ['PENDING_CONFIRMATION', 'CONFIRMED'].includes(item.status)
  );
  const stockItems: Array<GoodsStockItem & { expiresAt?: string | null }> = overview.stock ?? [];

  return (
    <section
      aria-labelledby="student-goods-heading"
      className="portal-page student-page student-workspace student-goods-page"
    >
      <header className="cc-access-header cc-goods-header">
        <div className="cc-goods-header__intro">
          <p className="section-kicker">Student goods support</p>
          <h1 id="student-goods-heading">Collect essentials through a confirmed handover.</h1>
          <p className="cc-student-lead">
            Availability updates live from the collection desk inventory. A selection is a request for the clerk to verify, not a stock reservation or a guarantee of collection.
          </p>
        </div>

        <div className="cc-student-header-actions cc-goods-header__actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={refreshAll}
            disabled={isSyncing}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{isSyncing ? 'Syncing…' : 'Refresh'}</span>
          </button>

          <Link to="/student/goods/history" className="cc-btn cc-btn--secondary cc-btn--sm">
            <History size={15} strokeWidth={2} aria-hidden="true" />
            <span>View collection history</span>
          </Link>

          {overview.eligibility.eligible && !active && (
            <Link to="/student/goods/request" className="cc-btn cc-btn--primary cc-btn--sm">
              <ShoppingBasket size={15} strokeWidth={2} aria-hidden="true" />
              <span>Choose available goods</span>
            </Link>
          )}
        </div>
      </header>

      <AllowanceSummary overview={overview} />

      {historyQuery.isError && (
        <div role="alert" className="cc-notice cc-notice--warning cc-student-alert">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <div className="cc-student-alert__body">
            <strong>Collection history temporarily unavailable</strong>
            <p>{getErrorMessage(historyQuery.error, 'Unable to load active handovers.')}</p>
          </div>
        </div>
      )}

      <div className="cc-goods-workspace-grid">
        <section className="cc-policy-card cc-goods-stock-panel" aria-labelledby="available-goods-heading">
          <div className="cc-policy-card__head">
            <div>
              <p className="section-kicker">Available goods</p>
              <h2 id="available-goods-heading">Current stock at the collection desk</h2>
            </div>
            <span className="cc-muted-count">
              {stockItems.length} {stockItems.length === 1 ? 'item type' : 'item types'} available
            </span>
          </div>

          {stockItems.length ? (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="goods-stock-table-caption"
              className="cc-responsive-table-wrap cc-goods-table-wrap"
            >
              <table className="cc-responsive-table cc-goods-stock-table">
                <caption id="goods-stock-table-caption" className="cc-sr-only">
                  Live inventory stock available at the collection desk
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Category</th>
                    <th scope="col">Available</th>
                    <th scope="col">Batch expiry</th>
                  </tr>
                </thead>
                <tbody>
                  {stockItems.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">{item.itemName}</th>
                      <td>
                        <span className="cc-chip">{item.category?.name ?? 'General'}</span>
                      </td>
                      <td className="cc-goods-qty">
                        <strong>
                          {item.availableQuantity} {item.unit}
                          {Number(item.availableQuantity) === 1 ? '' : 's'}
                        </strong>
                      </td>
                      <td>
                        {item.expiresAt
                          ? new Date(item.expiresAt).toLocaleDateString()
                          : 'Non-perishable'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="cc-empty">
              <span className="cc-empty__icon" aria-hidden="true">
                <Package size={24} strokeWidth={1.6} />
              </span>
              <p className="cc-empty__title">No inventory batches currently stocked</p>
              <p className="cc-empty__hint">
                There is no available stock at the moment. Live inventory batches appear automatically as soon as clerks receive in-kind donations.
              </p>
            </div>
          )}
        </section>

        <aside className="cc-goods-aside">
          {active && <CollectionConfirmation collection={active} />}

          <section className="cc-policy-card cc-goods-steps-card" aria-labelledby="how-collection-heading">
            <p className="section-kicker">Handover process</p>
            <h2 id="how-collection-heading">How collection works</h2>
            <ol className="cc-goods-steps">
              <li>
                <span>1</span>
                <div>
                  <strong>Prepare selection</strong>
                  <p>Choose available items within your live category and total unit limits.</p>
                </div>
              </li>
              <li>
                <span>2</span>
                <div>
                  <strong>Desk stock check</strong>
                  <p>At the desk, the clerk checks current stock and records the actual handover.</p>
                </div>
              </li>
              <li>
                <span>3</span>
                <div>
                  <strong>Independent confirmation</strong>
                  <p>Review the SMS/portal handover confirmation and approve only exact items.</p>
                </div>
              </li>
              <li>
                <span>4</span>
                <div>
                  <strong>Verified release</strong>
                  <p>Only a confirmed entry can be released and anchored to the audit ledger.</p>
                </div>
              </li>
            </ol>
          </section>
        </aside>
      </div>
    </section>
  );
}
