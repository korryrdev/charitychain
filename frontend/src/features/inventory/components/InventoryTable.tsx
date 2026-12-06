import { useState } from 'react';

export interface InventoryItemCategory {
  name: string;
}

export interface InventoryItemInfo {
  name: string;
  unit?: string | null;
  category?: InventoryItemCategory | null;
}

export interface InventoryBatchSummary {
  id: string;
  item?: InventoryItemInfo | null;
  availableQuantity: number | string;
  reservedQuantity: number | string;
  expiresAt?: string | number | Date | null;
  status: string;
}

export interface InventoryThresholds {
  lowStockUnits: number;
  expiryWindowDays: number;
}

export interface InventoryTableProps {
  items?: InventoryBatchSummary[];
  onSelect?: (batch: InventoryBatchSummary) => void;
  /** When given, batches that are low, expiring or expired get a badge. */
  thresholds?: InventoryThresholds | null;
  now?: number;
}

const DAY_MS = 86_400_000;

function batchBadges(batch: InventoryBatchSummary, thresholds: InventoryThresholds, now: number) {
  const badges: { label: string; tone: 'warn' | 'danger' }[] = [];
  if (batch.status === 'EXPIRED') {
    badges.push({ label: 'Expired', tone: 'danger' });
  } else if (batch.expiresAt && ['AVAILABLE', 'RESERVED'].includes(batch.status)) {
    const days = Math.ceil((new Date(batch.expiresAt).getTime() - now) / DAY_MS);
    if (days <= 0) badges.push({ label: 'Expired', tone: 'danger' });
    else if (days <= thresholds.expiryWindowDays) {
      badges.push({ label: `Expires in ${days} day${days === 1 ? '' : 's'}`, tone: 'warn' });
    }
  }
  if (batch.status === 'AVAILABLE' && Number(batch.availableQuantity) <= thresholds.lowStockUnits) {
    badges.push({ label: 'Low stock', tone: 'warn' });
  }
  return badges;
}

export function InventoryTable({ items = [], onSelect, thresholds = null, now }: InventoryTableProps) {
  const [mountedNow] = useState(() => Date.now());
  const effectiveNow = now ?? mountedNow;

  if (!items.length) {
    return (
      <div className="clerk-empty-card">
        <p className="muted">No inventory batches match this view.</p>
      </div>
    );
  }
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Category</th>
            <th>Available</th>
            <th>Reserved</th>
            <th>Expiry</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {items.map((batch) => (
            <tr
              key={batch.id}
              onClick={() => onSelect?.(batch)}
              className={onSelect ? 'is-clickable' : ''}
            >
              <td>
                {batch.item?.name}
                {thresholds &&
                  batchBadges(batch, thresholds, effectiveNow).map((badge) => (
                    <span key={badge.label} className={`badge badge--${badge.tone}`}>
                      {badge.label}
                    </span>
                  ))}
              </td>
              <td>{batch.item?.category?.name}</td>
              <td>
                {batch.availableQuantity} {batch.item?.unit}
              </td>
              <td>{batch.reservedQuantity}</td>
              <td>{batch.expiresAt ? new Date(batch.expiresAt).toLocaleDateString('en-KE') : '—'}</td>
              <td>{batch.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
