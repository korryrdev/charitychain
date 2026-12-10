import {
  DomainAuditWorkspace,
  type DomainAuditCategory,
} from '../../features/auditTrail/components/DomainAuditWorkspace';

const GOODS_CATEGORIES: readonly DomainAuditCategory[] = [
  {
    id: 'all',
    label: 'All goods & inventory',
    entityTypes: [
      'GOODS_COLLECTION',
      'PHYSICAL_DONATION',
      'PHYSICAL_DONATION_DECLARATION',
      'INVENTORY_BATCH',
      'INVENTORY_ITEM',
      'INVENTORY_CATEGORY',
      'STOCK_COUNT',
    ],
  },
  {
    id: 'collections',
    label: 'Student collections',
    entityTypes: ['GOODS_COLLECTION'],
  },
  {
    id: 'physical',
    label: 'Physical donations',
    entityTypes: ['PHYSICAL_DONATION', 'PHYSICAL_DONATION_DECLARATION'],
  },
  {
    id: 'inventory',
    label: 'Inventory & catalog',
    entityTypes: ['INVENTORY_BATCH', 'INVENTORY_ITEM', 'INVENTORY_CATEGORY'],
  },
  {
    id: 'stock-counts',
    label: 'Stock counts',
    entityTypes: ['STOCK_COUNT'],
  },
];

export function GoodsAuditPage() {
  return (
    <DomainAuditWorkspace
      domainKey="goods"
      kicker="Goods audit"
      title="Physical donation and collection events."
      lead="Live tamper-evident audit stream across physical declarations, clerk intake receipts, inventory batches, stock counts, and student collections, correlated with on-chain anchors and PeriodAnchor digests."
      categories={GOODS_CATEGORIES}
    />
  );
}
