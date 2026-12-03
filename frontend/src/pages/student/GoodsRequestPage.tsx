import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, RefreshCw } from 'lucide-react';
import { goodsCollectionApi } from '../../features/goodsCollection/services/goodsCollection.api';
import {
  GoodsSelector,
  type GoodsSelectedLine,
  type GoodsStockItem,
} from '../../features/goodsCollection/components/GoodsSelector';
import type { GoodsAllowanceEligibility } from '../../features/goodsCollection/components/AllowanceSummary';
import {
  validateGoodsSelection,
  type GoodsSelectionPolicy,
} from '../../features/goodsCollection/validation/goodsCollection.schema';
import { getErrorMessage } from '../../services/errorMapper';

interface GoodsRequestOverview {
  policy: GoodsSelectionPolicy;
  eligibility: GoodsAllowanceEligibility;
  stock: GoodsStockItem[];
  [key: string]: any;
}

export function GoodsRequestPage() {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<GoodsSelectedLine[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [prepared, setPrepared] = useState(false);

  const overviewQuery = useQuery<GoodsRequestOverview>({
    queryKey: ['student-goods-overview'],
    queryFn: async () => (await goodsCollectionApi.overview()) as GoodsRequestOverview,
    refetchOnWindowFocus: true,
    refetchInterval: 30_000,
  });

  if (overviewQuery.isError) {
    return (
      <section className="portal-page student-page student-workspace goods-request-page">
        <div role="alert" className="cc-notice cc-notice--danger cc-student-alert">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <div className="cc-student-alert__body">
            <strong>Unable to load available goods</strong>
            <p>{getErrorMessage(overviewQuery.error, 'Unable to load available goods.')}</p>
          </div>
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() =>
              void queryClient.invalidateQueries({ queryKey: ['student-goods-overview'] })
            }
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
      <section className="portal-page student-page student-workspace goods-request-page">
        <p className="loading-state" role="status">
          Loading available goods…
        </p>
      </section>
    );
  }

  const overview = overviewQuery.data;

  const prepare = () => {
    const next = validateGoodsSelection(selected, overview.policy);
    setErrors(next);
    if (!Object.keys(next).length) setPrepared(true);
  };

  return (
    <section
      aria-labelledby="goods-request-heading"
      className="portal-page student-page student-workspace goods-request-page"
    >
      <header className="cc-access-header cc-goods-header">
        <div className="cc-goods-header__intro">
          <p className="section-kicker">Goods request</p>
          <h1 id="goods-request-heading">Choose items for clerk verification.</h1>
        </div>
        <div className="cc-student-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            disabled={overviewQuery.isFetching}
            onClick={() =>
              void queryClient.invalidateQueries({ queryKey: ['student-goods-overview'] })
            }
          >
            <RefreshCw size={15} aria-hidden="true" />
            <span>{overviewQuery.isFetching ? 'Syncing…' : 'Refresh'}</span>
          </button>
          <Link className="cc-btn cc-btn--secondary cc-btn--sm" to="/student/goods">
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to goods support</span>
          </Link>
        </div>
      </header>

      {!overview.eligibility.eligible ? (
        <section className="cc-policy-card vetting-pending">
          <h2>Not currently eligible</h2>
          <p>{overview.eligibility.reason}</p>
          <Link className="cc-btn cc-btn--secondary cc-btn--sm" to="/student/goods">
            Back to goods support
          </Link>
        </section>
      ) : !prepared ? (
        <>
          <GoodsSelector
            stock={overview.stock}
            selected={selected}
            onChange={setSelected}
            policy={overview.policy}
          />
          {errors.lines && (
            <p className="form-error" role="alert">
              {errors.lines}
            </p>
          )}
          {Object.entries(errors)
            .filter(([key]) => key !== 'lines')
            .map(([key, value]) => (
              <p className="form-error" key={key}>
                {value}
              </p>
            ))}
          <div>
            <button className="cc-btn cc-btn--primary" type="button" onClick={prepare}>
              Prepare selection for the desk
            </button>
          </div>
        </>
      ) : (
        <section className="cc-policy-card goods-request-summary">
          <h2>Selection prepared</h2>
          <p>
            Bring this summary to the collection desk. It does not reserve stock. The clerk will create an independent record based on items actually available, then CharityChain will send an SMS for your Yes/No confirmation.
          </p>
          <ul>
            {selected.map((item) => (
              <li key={item.id}>
                <strong>
                  {item.quantity} {item.unit}
                </strong>{' '}
                {item.itemName} <span>({item.category.name})</span>
              </li>
            ))}
          </ul>
          <div className="cc-student-header-actions">
            <button
              className="cc-btn cc-btn--secondary cc-btn--sm"
              type="button"
              onClick={() => setPrepared(false)}
            >
              Edit selection
            </button>
            <Link className="cc-btn cc-btn--primary cc-btn--sm" to="/student/goods">
              Back to goods support
            </Link>
          </div>
        </section>
      )}
    </section>
  );
}
