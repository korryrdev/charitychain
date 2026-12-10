import {
  DomainAuditWorkspace,
  type DomainAuditCategory,
} from '../../features/auditTrail/components/DomainAuditWorkspace';

const MONEY_CATEGORIES: readonly DomainAuditCategory[] = [
  {
    id: 'all',
    label: 'All money & payouts',
    entityTypes: [
      'MONEY_DONATION',
      'PHYSICAL_CASH_DEPOSIT',
      'BANK_DEPOSIT',
      'DONATION_LOT',
      'LOT_POOL',
      'DISBURSEMENTS',
      'PAYMENT_WEBHOOK',
      'MALKIA_CASE',
    ],
  },
  {
    id: 'donations',
    label: 'Money donations',
    entityTypes: ['MONEY_DONATION'],
  },
  {
    id: 'deposits',
    label: 'Cash & bank deposits',
    entityTypes: ['PHYSICAL_CASH_DEPOSIT', 'BANK_DEPOSIT'],
  },
  {
    id: 'lots',
    label: 'Lots & pool',
    entityTypes: ['DONATION_LOT', 'LOT_POOL'],
  },
  {
    id: 'payouts',
    label: 'Disbursements & cases',
    entityTypes: ['DISBURSEMENTS', 'MALKIA_CASE'],
  },
  {
    id: 'webhooks',
    label: 'Payment webhooks',
    entityTypes: ['PAYMENT_WEBHOOK'],
  },
];

export function MoneyAuditPage() {
  return (
    <DomainAuditWorkspace
      domainKey="money"
      kicker="Money audit"
      title="Donation and payout events."
      lead="Live tamper-evident audit stream across monetary donations, cash and bank deposits, FIFO donation lots, and disbursements, correlated with on-chain anchors and PeriodAnchor digests."
      categories={MONEY_CATEGORIES}
    />
  );
}
