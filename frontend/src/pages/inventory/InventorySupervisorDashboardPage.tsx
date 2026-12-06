import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClerkLiveStatusBar } from '../../features/clerk/components/ClerkLiveStatusBar';
import {
  clerkOverviewApi,
  type ClerkOverview,
} from '../../features/clerk/services/clerkOverview.api';
import { inventoryApi } from '../../features/inventory/services/inventory.api';
import { getErrorMessage } from '../../services/errorMapper';

interface InventoryBatchSummary {
  availableQuantity?: number | string;
  available?: number | string;
  reservedQuantity?: number | string;
  reserved?: number | string;
}

interface InventoryTotals {
  batches: number;
  available: number;
  reserved: number;
  expiringSoon: number;
}

interface InventoryListResponse {
  items?: InventoryBatchSummary[];
}

export function InventorySupervisorDashboardPage() {
  const [batches, setBatches] = useState<InventoryBatchSummary[]>([]);
  const [overview, setOverview] = useState<ClerkOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [resolvedKey, setResolvedKey] = useState(-1);

  const loading = resolvedKey !== reloadKey;
  const refreshOversight = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let cancelled = false;
    const listPromise = inventoryApi
      .list({ pageSize: 100 })
      .then((result) => {
        if (cancelled) return;
        const payload = result as InventoryListResponse;
        setBatches(payload.items ?? []);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(getErrorMessage(cause, 'Failed to load inventory summary.'));
      });
    const overviewPromise = clerkOverviewApi
      .overview()
      .then((data) => {
        if (!cancelled) setOverview(data);
      })
      .catch(() => {
        if (!cancelled) setOverview(null);
      });
    void Promise.allSettled([listPromise, overviewPromise]).finally(() => {
      if (!cancelled) setResolvedKey(reloadKey);
    });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const fallbackTotals = useMemo(
    () =>
      batches.reduce<Omit<InventoryTotals, 'expiringSoon'>>(
        (summary, item) => ({
          batches: summary.batches + 1,
          available: summary.available + Number(item.availableQuantity ?? item.available ?? 0),
          reserved: summary.reserved + Number(item.reservedQuantity ?? item.reserved ?? 0),
        }),
        { batches: 0, available: 0, reserved: 0 }
      ),
    [batches]
  );

  const totals: InventoryTotals = overview?.inventory
    ? {
        batches: overview.inventory.activeBatches,
        available: overview.inventory.availableUnits,
        reserved: overview.inventory.reservedUnits,
        expiringSoon: overview.inventory.expiringSoon,
      }
    : { ...fallbackTotals, expiringSoon: 0 };

  const lowStock = overview?.inventory?.lowStock ?? [];
  const expiring = overview?.inventory?.expiring ?? [];

  return (
    <main className="portal-page clerk-page access-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Inventory supervision</p>
          <h1>Stock integrity and accountable adjustments.</h1>
          <p className="cc-policy-lead">
            Review accepted stock, reservations, expiry risk, and variances. Every adjustment needs
            a documented reason and enters the append-only audit trail.
          </p>
        </div>
      </header>

      <ClerkLiveStatusBar
        summary={
          loading && !overview
            ? 'Syncing live stock integrity…'
            : `${totals.batches} batch${totals.batches === 1 ? '' : 'es'} · ${totals.available} units available · ${totals.reserved} reserved · ${totals.expiringSoon} expiring`
        }
        blockchain={overview?.blockchain}
        syncing={loading}
        onRefresh={refreshOversight}
        refreshLabel="Refresh oversight"
      />

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <section className="clerk-oversight-metrics" aria-label="Inventory stock totals">
        <article>
          <span>Stock batches</span>
          <strong>{totals.batches}</strong>
          <small>Active store lots</small>
        </article>
        <article>
          <span>Available units</span>
          <strong>{totals.available}</strong>
          <small>Ready for student issue</small>
        </article>
        <article>
          <span>Reserved units</span>
          <strong>{totals.reserved}</strong>
          <small>Held for confirmed collections</small>
        </article>
        <article>
          <span>Expiring soon</span>
          <strong>{totals.expiringSoon}</strong>
          <small>
            Within {overview?.thresholds?.expiryWindowDays ?? 30} days
          </small>
        </article>
      </section>

      <div className="clerk-panels">
        <section className="clerk-panel" aria-labelledby="oversight-attention-heading">
          <h2 id="oversight-attention-heading">Stock needing review</h2>
          {lowStock.length === 0 && expiring.length === 0 ? (
            <p className="muted">
              No active stock batches are currently flagged as low stock or expiring within{' '}
              {overview?.thresholds?.expiryWindowDays ?? 30} days.
            </p>
          ) : (
            <ul className="clerk-list">
              {lowStock.map((item) => (
                <li key={`low-${item.itemId}`}>
                  <div>
                    <strong>{item.name}</strong>
                    <span>
                      {item.available} {item.unit} available
                    </span>
                  </div>
                  <em className="clerk-chip clerk-chip--attention">Low stock</em>
                </li>
              ))}
              {expiring.map((batch) => (
                <li key={`exp-${batch.batchId}`}>
                  <div>
                    <strong>{batch.itemName}</strong>
                    <span>
                      {batch.quantity} {batch.unit} · expires{' '}
                      {new Date(batch.expiresAt).toLocaleDateString('en-KE')}
                    </span>
                  </div>
                  <em className="clerk-chip clerk-chip--attention">Expiring</em>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="clerk-panel" aria-labelledby="oversight-controls-heading">
          <h2 id="oversight-controls-heading">Operational controls</h2>
          <p className="muted">
            Only donor-confirmed and inspection-accepted goods become available. This role cannot
            alter a donor confirmation, student eligibility, or collection confirmation.
          </p>
          <div className="clerk-control-actions">
            <Link className="primary-button" to="/inventory/stock">
              Review stock and record an adjustment
            </Link>
            <Link className="secondary-button" to="/clerk/receive">
              Receive donation
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
