import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, Package, RefreshCw } from 'lucide-react';
import { goodsCollectionApi } from '../../features/goodsCollection/services/goodsCollection.api';
import {
  CollectionConfirmation,
  type GoodsCollectionRecord,
} from '../../features/goodsCollection/components/CollectionConfirmation';
import { getErrorMessage } from '../../services/errorMapper';

export function CollectionHistoryPage() {
  const queryClient = useQueryClient();

  const historyQuery = useQuery<{ items?: Array<GoodsCollectionRecord & Record<string, any>> }>({
    queryKey: ['student-goods-collections'],
    queryFn: async () =>
      (await goodsCollectionApi.mine()) as {
        items?: Array<GoodsCollectionRecord & Record<string, any>>;
      },
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  const items = historyQuery.data?.items ?? [];

  return (
    <section
      aria-labelledby="collection-history-heading"
      className="portal-page student-page student-workspace collection-history-page"
    >
      <header className="cc-access-header cc-goods-header">
        <div className="cc-goods-header__intro">
          <p className="section-kicker">Collection history</p>
          <h1 id="collection-history-heading">Your goods handovers.</h1>
        </div>
        <div className="cc-student-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            disabled={historyQuery.isFetching}
            onClick={() =>
              void queryClient.invalidateQueries({ queryKey: ['student-goods-collections'] })
            }
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>{historyQuery.isFetching ? 'Syncing…' : 'Refresh'}</span>
          </button>
          <Link to="/student/goods" className="cc-btn cc-btn--secondary cc-btn--sm">
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to goods support</span>
          </Link>
        </div>
      </header>

      {historyQuery.isError && (
        <div role="alert" className="cc-notice cc-notice--danger cc-student-alert">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <div className="cc-student-alert__body">
            <strong>Unable to load collection history</strong>
            <p>{getErrorMessage(historyQuery.error, 'Unable to load collection history.')}</p>
          </div>
        </div>
      )}

      {historyQuery.isLoading ? (
        <p className="loading-state" role="status">
          Loading collection history…
        </p>
      ) : items.length ? (
        <div className="collection-history-list">
          {items.map((collection) => (
            <CollectionConfirmation key={collection.id} collection={collection} />
          ))}
        </div>
      ) : (
        <div className="cc-empty">
          <span className="cc-empty__icon" aria-hidden="true">
            <Package size={24} strokeWidth={1.6} />
          </span>
          <p className="cc-empty__title">No goods collection recorded</p>
          <p className="cc-empty__hint">
            No goods collection has been recorded for this account yet.
          </p>
        </div>
      )}
    </section>
  );
}
