export interface RequestedGoodsItem {
  itemId?: string;
  itemCode?: string;
  itemName?: string;
  unit?: string;
  categoryCode?: string;
  categoryName?: string;
  quantity?: number;
}

export function formatSupportType(
  type: string | undefined,
  variant: 'badge' | 'title' | 'support' = 'badge'
): string {
  const normalized = (type ?? '').toUpperCase();
  if (normalized === 'GOODS') {
    if (variant === 'support') return 'Physical goods support';
    if (variant === 'title') return 'Physical goods assistance';
    return 'Physical goods';
  }
  if (normalized === 'TUITION') {
    if (variant === 'support') return 'Tuition fee support';
    if (variant === 'title') return 'Tuition fee assistance';
    return 'TUITION';
  }
  if (normalized === 'UPKEEP') {
    if (variant === 'support') return 'Upkeep support';
    if (variant === 'title') return 'Upkeep assistance';
    return 'UPKEEP';
  }
  return (type ?? '').replaceAll('_', ' ');
}

export function formatRequestedGoods(items?: RequestedGoodsItem[] | null): string {
  if (!Array.isArray(items) || items.length === 0) return 'Physical goods';
  return items
    .map((entry) => {
      const qty = Number(entry.quantity ?? 1);
      const unit = entry.unit ? ` ${entry.unit}` : '';
      const name = entry.itemName || entry.itemCode || 'Item';
      return `${qty}${unit} ${name}`;
    })
    .join(', ');
}

export function formatApplicationRequest(application: {
  type?: string;
  requestedAmount?: string | number | null;
  currency?: string | null;
  requestedItems?: RequestedGoodsItem[] | null;
}): string {
  if ((application.type ?? '').toUpperCase() === 'GOODS') {
    return formatRequestedGoods(application.requestedItems);
  }
  const currency = application.currency || 'KES';
  const numeric = Number(application.requestedAmount ?? 0);
  if (!Number.isFinite(numeric)) return `${currency} 0`;
  return `${currency} ${numeric.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}
