import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Boxes,
  CheckCircle2,
  Download,
  GraduationCap,
  HandHeart,
  PackageCheck,
  RefreshCw,
  Search,
  ShieldCheck,
  TriangleAlert,
  Warehouse,
  X,
} from 'lucide-react';
import { adminApi, type AdminReportType } from '../../features/administration/services/admin.api';
import {
  formatApplicationRequest,
  formatSupportType,
  type RequestedGoodsItem,
} from '../../features/assistanceApplications/utils/formatRequestedGoods';
import { getErrorMessage } from '../../services/errorMapper';

type ActivityTab = 'feed' | 'moneyIn' | 'moneyOut' | 'store' | 'goodsIn' | 'goodsOut';
type FeedFilter = 'ALL' | 'MONEY_IN' | 'MONEY_OUT' | 'APPLICATION' | 'GOODS_IN' | 'GOODS_OUT';
type MoneyInView = 'transactions' | 'donors';
type MoneyStatusFilter = 'ALL' | 'CONFIRMED' | 'PENDING' | 'FAILED';
type MoneyOutView = 'disbursements' | 'applications';
type StoreView = 'byItem' | 'batches' | 'movements';
type GoodsInFilter = 'ALL' | 'CONFIRMED' | 'PENDING' | 'REJECTED';
type GoodsOutFilter = 'ALL' | 'RELEASED' | 'PENDING' | 'OTHER';

interface ActivitySummary {
  totalMoneyReceived: number;
  confirmedMoneyCount: number;
  pendingMoneyCount: number;
  failedMoneyCount: number;
  uniqueMoneyDonors: number;
  totalFundsDisbursed: number;
  succeededDisbursementCount: number;
  pendingDisbursementCount: number;
  failedDisbursementCount: number;
  committedApplicationsAmount: number;
  activeApplicationsCount: number;
  studentsFundedCount: number;
  netPoolBalance: number;
  storeAvailableUnits: number;
  storeReservedUnits: number;
  storeIssuedUnits: number;
  storeReceivedUnits: number;
  storeDamagedUnits: number;
  storeBatchCount: number;
  storeDistinctItems: number;
  goodsDonationsConfirmedCount: number;
  goodsDonationsPendingCount: number;
  goodsIssuedCollectionsCount: number;
  goodsPendingCollectionsCount: number;
  studentsIssuedGoodsCount: number;
}

interface MoneyInRow {
  id: string;
  source: 'ONLINE' | 'PHYSICAL_CASH';
  reference: string;
  trackingId: string | null;
  providerReceipt: string | null;
  donorKey: string;
  donorName: string;
  donorEmail: string | null;
  donorAlias: string | null;
  privacyMode: string;
  amount: number;
  currency: string;
  channel: string;
  purpose: string;
  status: string;
  failureReason: string | null;
  confirmedAt: string | null;
  createdAt: string | null;
}

interface DisbursementRow {
  id: string;
  applicationReference: string;
  applicationType: string;
  semester: string;
  studentId: string | null;
  studentName: string;
  registrationNumber: string;
  programme: string;
  amount: number;
  currency: string;
  type: string;
  status: string;
  provider: string;
  destination: string;
  destinationReference: string;
  providerTransactionId: string | null;
  failureMessage: string | null;
  initiatedAt: string | null;
  completedAt: string | null;
  createdAt: string | null;
}

interface ApplicationRow {
  id: string;
  reference: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  programme: string;
  semester: string;
  type: string;
  requestedAmount: number;
  requestedItems?: RequestedGoodsItem[];
  currency: string;
  status: string;
  reason: string;
  disbursementStatus: string | null;
  disbursementAmount: number | null;
  submittedAt: string | null;
  createdAt: string | null;
}

interface GoodsInRow {
  id: string;
  reference: string;
  kind: string;
  status: string;
  donorKey: string;
  donorName: string;
  donorEmail: string | null;
  donorAlias: string | null;
  privacyMode: string;
  recordedBy: string;
  itemsSummary: string;
  totalUnits: number;
  lines: Array<{
    id: string;
    itemName: string;
    quantity: number;
    acceptedQuantity: number | null;
    unit: string;
    inspectionStatus: string;
  }>;
  confirmedAt: string | null;
  inspectedAt: string | null;
  createdAt: string | null;
}

interface StoreItemSummary {
  itemId: string;
  itemName: string;
  sku: string;
  unit: string;
  categoryCode: string;
  categoryName: string;
  receivedQuantity: number;
  availableQuantity: number;
  reservedQuantity: number;
  issuedQuantity: number;
  damagedQuantity: number;
  batchCount: number;
  locations: string[];
}

interface StoreBatchRow {
  id: string;
  batchNumber: string;
  itemId: string;
  itemName: string;
  sku: string;
  unit: string;
  categoryCode: string;
  categoryName: string;
  locationCode: string;
  locationName: string;
  donorName: string;
  sourceDonationRef: string | null;
  receivedQuantity: number;
  availableQuantity: number;
  reservedQuantity: number;
  issuedQuantity: number;
  damagedQuantity: number;
  status: string;
  expiresAt: string | null;
  receivedAt: string | null;
}

interface StockMovementRow {
  id: string;
  type: string;
  quantity: number;
  availableAfter: number;
  reservedAfter: number;
  batchNumber: string;
  itemName: string;
  unit: string;
  locationName: string;
  referenceType: string;
  referenceId: string;
  reason: string | null;
  createdAt: string | null;
}

interface GoodsOutRow {
  id: string;
  reference: string;
  status: string;
  studentId: string;
  studentName: string;
  registrationNumber: string;
  programme: string;
  semester: string;
  recordedBy: string;
  releasedBy: string | null;
  itemsSummary: string;
  totalUnits: number;
  lines: Array<{
    id: string;
    itemName: string;
    categoryCode: string;
    unit: string;
    quantity: number;
    batchNumber: string;
  }>;
  reservedAt: string | null;
  confirmedAt: string | null;
  releasedAt: string | null;
  createdAt: string | null;
}

interface DonorSummaryRow {
  donorKey: string;
  donorName: string;
  donorEmail: string | null;
  donorAlias: string | null;
  privacyMode: string;
  confirmedMoneyTotal: number;
  confirmedMoneyCount: number;
  confirmedGoodsDonations: number;
  confirmedGoodsUnits: number;
  lastContributionAt: string | null;
}

interface TimelineRow {
  id: string;
  category: 'MONEY_IN' | 'MONEY_OUT' | 'APPLICATION' | 'GOODS_IN' | 'GOODS_OUT';
  direction: 'IN' | 'OUT';
  title: string;
  actor: string;
  counterparty: string;
  reference: string;
  status: string;
  timestamp: string | null;
}

interface ActivityLedgerData {
  generatedAt: string;
  summary: ActivitySummary;
  moneyIn: MoneyInRow[];
  moneyOut: {
    disbursements: DisbursementRow[];
    applications: ApplicationRow[];
  };
  goodsIn: GoodsInRow[];
  storeStock: {
    byItem: StoreItemSummary[];
    batches: StoreBatchRow[];
    movements: StockMovementRow[];
  };
  goodsOut: GoodsOutRow[];
  donorSummaries: DonorSummaryRow[];
  timeline: TimelineRow[];
}

const fmtKes = (amount: number | null | undefined, currency = 'KES') =>
  `${currency} ${Number(amount ?? 0).toLocaleString('en-KE', { maximumFractionDigits: 2 })}`;

const fmtCount = (value: number | null | undefined) => Number(value ?? 0).toLocaleString('en-KE');

const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-KE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const fmtEnum = (value: string | null | undefined) => {
  if (!value) return '—';
  const custom: Record<string, string> = {
    MPESA_STK: 'M-Pesa STK',
    MPESA_PAYBILL: 'M-Pesa Paybill',
    PHYSICAL_CASH: 'Physical cash',
    AWAITING_DONOR_CONFIRMATION: 'Awaiting confirmation',
    AWAITING_APPROVALS: 'Awaiting approvals',
    DISBURSEMENT_PENDING: 'Pending disbursement',
    PENDING_CONFIRMATION: 'Pending confirmation',
    PAYMENT_REQUESTED: 'Payment requested',
    PROVIDER_PENDING: 'Provider pending',
    DEPOSIT_PENDING: 'Deposit pending',
    DEPOSIT_MATCHED: 'Deposit matched',
    MANUAL_REVIEW: 'Manual review',
    ADJUST_IN: 'Adjustment (+)',
    ADJUST_OUT: 'Adjustment (−)',
    COUNT_CORRECTION: 'Stock count',
  };
  if (custom[value]) return custom[value];
  return value
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/^\w/, (ch) => ch.toUpperCase());
};

const statusPillClass = (status: string) => {
  if (
    ['RECONCILED', 'CONFIRMED', 'SUCCEEDED', 'ACCEPTED', 'RELEASED', 'AVAILABLE', 'FUNDED', 'APPROVED', 'DEPOSIT_MATCHED'].includes(
      status
    )
  ) {
    return 'cc-status-pill cc-status-pill--active';
  }
  if (
    [
      'CREATED',
      'PAYMENT_REQUESTED',
      'PROVIDER_PENDING',
      'AWAITING_DONOR_CONFIRMATION',
      'AWAITING_APPROVALS',
      'VERIFIED',
      'MANUAL_REVIEW',
      'DISBURSEMENT_PENDING',
      'PROCESSING',
      'PENDING_CONFIRMATION',
      'DEPOSIT_PENDING',
      'INSPECTION',
      'RESERVED',
      'SUBMITTED',
      'VETTING',
    ].includes(status)
  ) {
    return 'cc-status-pill cc-status-pill--pending_verification';
  }
  if (['FAILED', 'REVERSED', 'REJECTED', 'DECLINED', 'EXPIRED', 'QUARANTINED'].includes(status)) {
    return 'cc-status-pill cc-status-pill--suspended';
  }
  return 'cc-status-pill cc-inv-status--hidden';
};

const CONFIRMED_MONEY = new Set(['CONFIRMED', 'RECONCILED', 'ACCEPTED', 'DEPOSIT_PENDING', 'DEPOSIT_MATCHED']);
const PENDING_MONEY = new Set(['CREATED', 'PAYMENT_REQUESTED', 'PROVIDER_PENDING', 'DRAFT', 'AWAITING_DONOR_CONFIRMATION']);
const CONFIRMED_GOODS = new Set(['CONFIRMED', 'ACCEPTED', 'DEPOSIT_PENDING', 'DEPOSIT_MATCHED', 'RECONCILED']);
const PENDING_GOODS = new Set(['DRAFT', 'AWAITING_DONOR_CONFIRMATION', 'INSPECTION']);

export function AdminActivityLedgerPage() {
  const baseId = useId();
  const tabRefs = useRef<Partial<Record<ActivityTab, HTMLButtonElement | null>>>({});

  const [ledger, setLedger] = useState<ActivityLedgerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActivityTab>('feed');
  const [search, setSearch] = useState('');
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('ALL');
  const [moneyInView, setMoneyInView] = useState<MoneyInView>('transactions');
  const [moneyStatusFilter, setMoneyStatusFilter] = useState<MoneyStatusFilter>('ALL');
  const [moneyOutView, setMoneyOutView] = useState<MoneyOutView>('disbursements');
  const [storeView, setStoreView] = useState<StoreView>('byItem');
  const [goodsInFilter, setGoodsInFilter] = useState<GoodsInFilter>('ALL');
  const [goodsOutFilter, setGoodsOutFilter] = useState<GoodsOutFilter>('ALL');

  const fetchLedger = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    setError(null);
    try {
      const response = (await adminApi.activityLedger()) as { activity?: ActivityLedgerData };
      if (response?.activity) {
        setLedger(response.activity);
      }
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Could not load activity and resource flows.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchLedger(false);
  }, [fetchLedger]);

  const handleExport = async (reportType: AdminReportType, format: 'pdf' | 'csv') => {
    const key = `${reportType}-${format}`;
    setExporting(key);
    setError(null);
    setNotice(null);
    try {
      const filename = await adminApi.downloadReport(reportType, format);
      setNotice(`Downloaded ${filename}.`);
    } catch (cause: unknown) {
      setError(getErrorMessage(cause, 'Could not export operational report.'));
    } finally {
      setExporting(null);
    }
  };

  const tabOrder: ActivityTab[] = ['feed', 'moneyIn', 'moneyOut', 'store', 'goodsIn', 'goodsOut'];
  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const idx = tabOrder.indexOf(activeTab);
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = (idx + 1) % tabOrder.length;
    else if (event.key === 'ArrowLeft') next = (idx - 1 + tabOrder.length) % tabOrder.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabOrder.length - 1;
    if (next === null) return;
    event.preventDefault();
    const target = tabOrder[next];
    setActiveTab(target);
    tabRefs.current[target]?.focus();
  };

  const query = search.trim().toLowerCase();

  const filteredTimeline = useMemo(() => {
    const rows = ledger?.timeline ?? [];
    return rows.filter((row) => {
      if (feedFilter !== 'ALL' && row.category !== feedFilter) return false;
      if (!query) return true;
      return (
        row.title.toLowerCase().includes(query) ||
        row.actor.toLowerCase().includes(query) ||
        row.counterparty.toLowerCase().includes(query) ||
        row.reference.toLowerCase().includes(query) ||
        row.status.toLowerCase().includes(query)
      );
    });
  }, [ledger, feedFilter, query]);

  const filteredMoneyIn = useMemo(() => {
    const rows = ledger?.moneyIn ?? [];
    return rows.filter((row) => {
      if (moneyStatusFilter === 'CONFIRMED' && !CONFIRMED_MONEY.has(row.status)) return false;
      if (moneyStatusFilter === 'PENDING' && !PENDING_MONEY.has(row.status)) return false;
      if (moneyStatusFilter === 'FAILED' && !['FAILED', 'REVERSED', 'REJECTED', 'DECLINED'].includes(row.status)) {
        return false;
      }
      if (!query) return true;
      return (
        row.donorName.toLowerCase().includes(query) ||
        (row.donorEmail ?? '').toLowerCase().includes(query) ||
        (row.donorAlias ?? '').toLowerCase().includes(query) ||
        row.reference.toLowerCase().includes(query) ||
        (row.trackingId ?? '').toLowerCase().includes(query) ||
        row.channel.toLowerCase().includes(query)
      );
    });
  }, [ledger, moneyStatusFilter, query]);

  const filteredDonors = useMemo(() => {
    const rows = ledger?.donorSummaries ?? [];
    if (!query) return rows;
    return rows.filter(
      (row) =>
        row.donorName.toLowerCase().includes(query) ||
        (row.donorEmail ?? '').toLowerCase().includes(query) ||
        (row.donorAlias ?? '').toLowerCase().includes(query)
    );
  }, [ledger, query]);

  const filteredDisbursements = useMemo(() => {
    const rows = ledger?.moneyOut.disbursements ?? [];
    if (!query) return rows;
    return rows.filter(
      (row) =>
        row.studentName.toLowerCase().includes(query) ||
        row.registrationNumber.toLowerCase().includes(query) ||
        row.programme.toLowerCase().includes(query) ||
        row.applicationReference.toLowerCase().includes(query) ||
        row.destination.toLowerCase().includes(query) ||
        row.status.toLowerCase().includes(query)
    );
  }, [ledger, query]);

  const filteredApplications = useMemo(() => {
    const rows = ledger?.moneyOut.applications ?? [];
    if (!query) return rows;
    return rows.filter(
      (row) =>
        row.studentName.toLowerCase().includes(query) ||
        row.registrationNumber.toLowerCase().includes(query) ||
        row.programme.toLowerCase().includes(query) ||
        row.reference.toLowerCase().includes(query) ||
        row.type.toLowerCase().includes(query) ||
        row.status.toLowerCase().includes(query)
    );
  }, [ledger, query]);

  const filteredStoreItems = useMemo(() => {
    const rows = ledger?.storeStock.byItem ?? [];
    if (!query) return rows;
    return rows.filter(
      (row) =>
        row.itemName.toLowerCase().includes(query) ||
        row.sku.toLowerCase().includes(query) ||
        row.categoryName.toLowerCase().includes(query) ||
        row.categoryCode.toLowerCase().includes(query) ||
        row.locations.some((loc) => loc.toLowerCase().includes(query))
    );
  }, [ledger, query]);

  const filteredBatches = useMemo(() => {
    const rows = ledger?.storeStock.batches ?? [];
    if (!query) return rows;
    return rows.filter(
      (row) =>
        row.batchNumber.toLowerCase().includes(query) ||
        row.itemName.toLowerCase().includes(query) ||
        row.categoryName.toLowerCase().includes(query) ||
        row.locationName.toLowerCase().includes(query) ||
        row.donorName.toLowerCase().includes(query)
    );
  }, [ledger, query]);

  const filteredMovements = useMemo(() => {
    const rows = ledger?.storeStock.movements ?? [];
    if (!query) return rows;
    return rows.filter(
      (row) =>
        row.itemName.toLowerCase().includes(query) ||
        row.batchNumber.toLowerCase().includes(query) ||
        row.type.toLowerCase().includes(query) ||
        (row.reason ?? '').toLowerCase().includes(query) ||
        row.locationName.toLowerCase().includes(query)
    );
  }, [ledger, query]);

  const filteredGoodsIn = useMemo(() => {
    const rows = ledger?.goodsIn ?? [];
    return rows.filter((row) => {
      if (goodsInFilter === 'CONFIRMED' && !CONFIRMED_GOODS.has(row.status)) return false;
      if (goodsInFilter === 'PENDING' && !PENDING_GOODS.has(row.status)) return false;
      if (goodsInFilter === 'REJECTED' && !['REJECTED', 'DECLINED'].includes(row.status)) return false;
      if (!query) return true;
      return (
        row.donorName.toLowerCase().includes(query) ||
        (row.donorEmail ?? '').toLowerCase().includes(query) ||
        row.reference.toLowerCase().includes(query) ||
        row.itemsSummary.toLowerCase().includes(query) ||
        row.recordedBy.toLowerCase().includes(query)
      );
    });
  }, [ledger, goodsInFilter, query]);

  const filteredGoodsOut = useMemo(() => {
    const rows = ledger?.goodsOut ?? [];
    return rows.filter((row) => {
      if (goodsOutFilter === 'RELEASED' && row.status !== 'RELEASED') return false;
      if (goodsOutFilter === 'PENDING' && !['PENDING_CONFIRMATION', 'CONFIRMED'].includes(row.status)) {
        return false;
      }
      if (goodsOutFilter === 'OTHER' && ['RELEASED', 'PENDING_CONFIRMATION', 'CONFIRMED'].includes(row.status)) {
        return false;
      }
      if (!query) return true;
      return (
        row.studentName.toLowerCase().includes(query) ||
        row.registrationNumber.toLowerCase().includes(query) ||
        row.programme.toLowerCase().includes(query) ||
        row.reference.toLowerCase().includes(query) ||
        row.itemsSummary.toLowerCase().includes(query)
      );
    });
  }, [ledger, goodsOutFilter, query]);

  const s = ledger?.summary;

  return (
    <main className="portal-page admin-page access-workspace inventory-workspace cc-flow-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Super Admin ledger</p>
          <h1>Activity &amp; resource flows</h1>
          <p className="cc-policy-lead">
            Live record of all funds donated, disbursements to students, goods received into store, current stock balances, and items issued out.
          </p>
        </div>

        <div className="cc-flow-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void fetchLedger(true)}
            disabled={refreshing}
          >
            <RefreshCw size={15} className={refreshing ? 'cc-spin' : undefined} aria-hidden="true" />
            <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            className="cc-btn cc-btn--primary cc-btn--sm"
            onClick={() => void handleExport('overview', 'pdf')}
            disabled={exporting !== null}
          >
            <Download size={15} aria-hidden="true" />
            <span>{exporting === 'overview-pdf' ? 'Exporting…' : 'Executive PDF'}</span>
          </button>
        </div>
      </header>

      {error && (
        <div className="cc-notice cc-notice--danger cc-access-banner" role="alert">
          <TriangleAlert size={18} strokeWidth={2} aria-hidden="true" />
          <p>{error}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss error"
            onClick={() => setError(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {notice && (
        <div className="cc-notice cc-notice--success cc-access-banner" role="status">
          <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
          <p>{notice}</p>
          <button
            type="button"
            className="cc-icon-btn cc-access-banner__close"
            aria-label="Dismiss message"
            onClick={() => setNotice(null)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 6-CARD EXECUTIVE FLOW STRIP */}
      <section className="cc-flow-kpis" aria-label="Resource flow totals">
        <article className="cc-policy-stat cc-policy-stat--primary">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Money received</span>
            <Banknote size={16} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{fmtKes(s?.totalMoneyReceived)}</strong>
          <p className="cc-policy-stat__sub">
            {fmtCount(s?.confirmedMoneyCount)} confirmed from {fmtCount(s?.uniqueMoneyDonors)}{' '}
            {(s?.uniqueMoneyDonors ?? 0) === 1 ? 'donor' : 'donors'}
            {(s?.pendingMoneyCount ?? 0) > 0 ? ` · ${fmtCount(s?.pendingMoneyCount)} pending` : ''}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Funds disbursed out</span>
            <GraduationCap size={16} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{fmtKes(s?.totalFundsDisbursed)}</strong>
          <p className="cc-policy-stat__sub">
            {fmtCount(s?.succeededDisbursementCount)} paid to {fmtCount(s?.studentsFundedCount)}{' '}
            {(s?.studentsFundedCount ?? 0) === 1 ? 'student' : 'students'} · {fmtCount(s?.activeApplicationsCount)} active{' '}
            {(s?.activeApplicationsCount ?? 0) === 1 ? 'request' : 'requests'}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Net pool balance</span>
            <Activity size={16} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">{fmtKes(s?.netPoolBalance)}</strong>
          <p className="cc-policy-stat__sub">
            {(s?.committedApplicationsAmount ?? 0) > 0
              ? `${fmtKes(s?.committedApplicationsAmount)} approved awaiting payout`
              : 'Received minus completed disbursements'}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Goods donated in</span>
            <HandHeart size={16} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {fmtCount(s?.goodsDonationsConfirmedCount)} confirmed
          </strong>
          <p className="cc-policy-stat__sub">
            {fmtCount(s?.storeReceivedUnits)} received {(s?.storeReceivedUnits ?? 0) === 1 ? 'unit' : 'units'}
            {(s?.goodsDonationsPendingCount ?? 0) > 0
              ? ` · ${fmtCount(s?.goodsDonationsPendingCount)} awaiting confirmation`
              : ''}
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Goods in store</span>
            <Warehouse size={16} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {fmtCount(s?.storeAvailableUnits)} {(s?.storeAvailableUnits ?? 0) === 1 ? 'unit' : 'units'}
          </strong>
          <p className="cc-policy-stat__sub">
            {fmtCount(s?.storeReservedUnits)} reserved · {fmtCount(s?.storeBatchCount)}{' '}
            {(s?.storeBatchCount ?? 0) === 1 ? 'batch' : 'batches'} ({fmtCount(s?.storeDistinctItems)}{' '}
            {(s?.storeDistinctItems ?? 0) === 1 ? 'item' : 'items'})
          </p>
        </article>

        <article className="cc-policy-stat">
          <div className="cc-policy-stat__head">
            <span className="cc-policy-stat__label">Goods given to students</span>
            <PackageCheck size={16} aria-hidden="true" />
          </div>
          <strong className="cc-policy-stat__value">
            {fmtCount(s?.storeIssuedUnits)} issued
          </strong>
          <p className="cc-policy-stat__sub">
            {fmtCount(s?.goodsIssuedCollectionsCount)} released to {fmtCount(s?.studentsIssuedGoodsCount)}{' '}
            {(s?.studentsIssuedGoodsCount ?? 0) === 1 ? 'student' : 'students'}
            {(s?.goodsPendingCollectionsCount ?? 0) > 0
              ? ` · ${fmtCount(s?.goodsPendingCollectionsCount)} pending`
              : ''}
          </p>
        </article>
      </section>

      {/* SECTION TABS */}
      <div
        role="tablist"
        aria-label="Activity and resource flow sections"
        className="cc-tabs"
        onKeyDown={handleTabKeyDown}
      >
        {(
          [
            ['feed', 'Activity feed', ledger?.timeline.length ?? 0, Activity],
            ['moneyIn', 'Money in', ledger?.moneyIn.length ?? 0, Banknote],
            [
              'moneyOut',
              'Funds out & students',
              (ledger?.moneyOut.disbursements.length ?? 0) + (ledger?.moneyOut.applications.length ?? 0),
              GraduationCap,
            ],
            ['store', 'Goods in store', ledger?.storeStock.byItem.length ?? 0, Warehouse],
            ['goodsIn', 'Goods donated in', ledger?.goodsIn.length ?? 0, Boxes],
            ['goodsOut', 'Goods to students', ledger?.goodsOut.length ?? 0, PackageCheck],
          ] as const
        ).map(([tabKey, label, count, Icon]) => (
          <button
            key={tabKey}
            ref={(el) => {
              tabRefs.current[tabKey] = el;
            }}
            id={`${baseId}-tab-${tabKey}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tabKey}
            aria-controls={`${baseId}-panel-${tabKey}`}
            tabIndex={activeTab === tabKey ? 0 : -1}
            className="cc-tab"
            onClick={() => setActiveTab(tabKey)}
          >
            <Icon size={15} aria-hidden="true" />
            <span>{label}</span>
            <span className="cc-tab__count">{count}</span>
          </button>
        ))}
      </div>

      {/* GLOBAL SEARCH + CONTEXTUAL EXPORT BAR */}
      <div className="cc-access-toolbar cc-inv-toolbar">
        <label className="cc-access-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search activity records"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by donor, student, reg no., reference, item, or channel…"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          {search && (
            <button
              type="button"
              className="cc-registry-search__clear"
              aria-label="Clear search"
              onClick={() => setSearch('')}
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </label>

        <div className="cc-inv-toolbar__controls">
          {activeTab === 'feed' && (
            <div className="cc-filter-pills" role="group" aria-label="Filter feed category">
              {(
                [
                  ['ALL', 'All'],
                  ['MONEY_IN', 'Money in'],
                  ['MONEY_OUT', 'Funds out'],
                  ['APPLICATION', 'Requests'],
                  ['GOODS_IN', 'Goods in'],
                  ['GOODS_OUT', 'Goods out'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={feedFilter === value}
                  className={`cc-chip${feedFilter === value ? ' is-selected' : ''}`}
                  onClick={() => setFeedFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'moneyIn' && (
            <>
              <div className="cc-registry-pills" role="group" aria-label="Money in view">
                <button
                  type="button"
                  aria-pressed={moneyInView === 'transactions'}
                  className={`cc-registry-pill${moneyInView === 'transactions' ? ' is-active' : ''}`}
                  onClick={() => setMoneyInView('transactions')}
                >
                  Transactions
                </button>
                <button
                  type="button"
                  aria-pressed={moneyInView === 'donors'}
                  className={`cc-registry-pill${moneyInView === 'donors' ? ' is-active' : ''}`}
                  onClick={() => setMoneyInView('donors')}
                >
                  By donor ({ledger?.donorSummaries.length ?? 0})
                </button>
              </div>
              {moneyInView === 'transactions' && (
                <div className="cc-filter-pills" role="group" aria-label="Filter money status">
                  {(
                    [
                      ['ALL', 'All'],
                      ['CONFIRMED', 'Confirmed'],
                      ['PENDING', 'Pending'],
                      ['FAILED', 'Failed'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={moneyStatusFilter === value}
                      className={`cc-chip${moneyStatusFilter === value ? ' is-selected' : ''}`}
                      onClick={() => setMoneyStatusFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="cc-btn cc-btn--ghost cc-btn--sm"
                onClick={() => void handleExport('donations', 'csv')}
                disabled={exporting !== null}
              >
                <Download size={14} aria-hidden="true" />
                <span>{exporting === 'donations-csv' ? 'Exporting…' : 'CSV'}</span>
              </button>
            </>
          )}

          {activeTab === 'moneyOut' && (
            <>
              <div className="cc-registry-pills" role="group" aria-label="Funds out view">
                <button
                  type="button"
                  aria-pressed={moneyOutView === 'disbursements'}
                  className={`cc-registry-pill${moneyOutView === 'disbursements' ? ' is-active' : ''}`}
                  onClick={() => setMoneyOutView('disbursements')}
                >
                  Disbursements ({ledger?.moneyOut.disbursements.length ?? 0})
                </button>
                <button
                  type="button"
                  aria-pressed={moneyOutView === 'applications'}
                  className={`cc-registry-pill${moneyOutView === 'applications' ? ' is-active' : ''}`}
                  onClick={() => setMoneyOutView('applications')}
                >
                  Student requests ({ledger?.moneyOut.applications.length ?? 0})
                </button>
              </div>
              <button
                type="button"
                className="cc-btn cc-btn--ghost cc-btn--sm"
                onClick={() => void handleExport('applications', 'csv')}
                disabled={exporting !== null}
              >
                <Download size={14} aria-hidden="true" />
                <span>{exporting === 'applications-csv' ? 'Exporting…' : 'CSV'}</span>
              </button>
            </>
          )}

          {activeTab === 'store' && (
            <>
              <div className="cc-registry-pills" role="group" aria-label="Store stock view">
                <button
                  type="button"
                  aria-pressed={storeView === 'byItem'}
                  className={`cc-registry-pill${storeView === 'byItem' ? ' is-active' : ''}`}
                  onClick={() => setStoreView('byItem')}
                >
                  By item ({ledger?.storeStock.byItem.length ?? 0})
                </button>
                <button
                  type="button"
                  aria-pressed={storeView === 'batches'}
                  className={`cc-registry-pill${storeView === 'batches' ? ' is-active' : ''}`}
                  onClick={() => setStoreView('batches')}
                >
                  Batches ({ledger?.storeStock.batches.length ?? 0})
                </button>
                <button
                  type="button"
                  aria-pressed={storeView === 'movements'}
                  className={`cc-registry-pill${storeView === 'movements' ? ' is-active' : ''}`}
                  onClick={() => setStoreView('movements')}
                >
                  Movements ({ledger?.storeStock.movements.length ?? 0})
                </button>
              </div>
              <button
                type="button"
                className="cc-btn cc-btn--ghost cc-btn--sm"
                onClick={() => void handleExport('inventory', 'csv')}
                disabled={exporting !== null}
              >
                <Download size={14} aria-hidden="true" />
                <span>{exporting === 'inventory-csv' ? 'Exporting…' : 'CSV'}</span>
              </button>
            </>
          )}

          {activeTab === 'goodsIn' && (
            <div className="cc-filter-pills" role="group" aria-label="Filter physical goods donations">
              {(
                [
                  ['ALL', 'All'],
                  ['CONFIRMED', 'Confirmed'],
                  ['PENDING', 'Pending'],
                  ['REJECTED', 'Rejected'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={goodsInFilter === value}
                  className={`cc-chip${goodsInFilter === value ? ' is-selected' : ''}`}
                  onClick={() => setGoodsInFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          {activeTab === 'goodsOut' && (
            <div className="cc-filter-pills" role="group" aria-label="Filter student goods collections">
              {(
                [
                  ['ALL', 'All'],
                  ['RELEASED', 'Released'],
                  ['PENDING', 'Pending'],
                  ['OTHER', 'Cancelled / Rejected'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={goodsOutFilter === value}
                  className={`cc-chip${goodsOutFilter === value ? ' is-selected' : ''}`}
                  onClick={() => setGoodsOutFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div className="cc-policy-skeleton">Loading live operational activity ledger…</div>
      ) : (
        <>
          {/* TAB 1: UNIFIED ACTIVITY FEED */}
          <div
            role="tabpanel"
            id={`${baseId}-panel-feed`}
            aria-labelledby={`${baseId}-tab-feed`}
            hidden={activeTab !== 'feed'}
          >
            <div className="cc-access-panel">
              {filteredTimeline.length === 0 ? (
                <div className="cc-inv-empty-state">
                  <h3>No activity records match</h3>
                  <p>Adjust your search or category filter to view money and goods flows.</p>
                </div>
              ) : (
                <div tabIndex={0} role="region" aria-label="Unified activity timeline" className="cc-table-wrap cc-inv-table-wrap">
                  <table className="cc-users-table cc-inv-table">
                    <thead>
                      <tr>
                        <th scope="col">Flow</th>
                        <th scope="col">Activity</th>
                        <th scope="col">From / Actor</th>
                        <th scope="col">To / Counterparty</th>
                        <th scope="col">Reference</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="cc-inv-num-col">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTimeline.map((row) => (
                        <tr key={row.id}>
                          <td data-label="Flow">
                            <span
                              className={`cc-flow-dir ${
                                row.direction === 'IN' ? 'cc-flow-dir--in' : 'cc-flow-dir--out'
                              }`}
                            >
                              {row.direction === 'IN' ? (
                                <ArrowDownLeft size={13} aria-hidden="true" />
                              ) : (
                                <ArrowUpRight size={13} aria-hidden="true" />
                              )}
                              <span>{fmtEnum(row.category)}</span>
                            </span>
                          </td>
                          <th scope="row" className="cc-inv-item-cell">
                            <span className="cc-inv-item-cell__name">{row.title}</span>
                          </th>
                          <td data-label="From / Actor">{row.actor}</td>
                          <td data-label="To / Counterparty">{row.counterparty}</td>
                          <td data-label="Reference">
                            <code className="cc-inv-code">{row.reference}</code>
                          </td>
                          <td data-label="Status">
                            <span className={statusPillClass(row.status)}>
                              <span className="cc-status-pill__dot" aria-hidden="true" />
                              <span>{fmtEnum(row.status)}</span>
                            </span>
                          </td>
                          <td data-label="Timestamp" className="cc-inv-num-cell">
                            <span className="cc-inv-muted">{fmtDate(row.timestamp)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(ledger?.donorSummaries.length ?? 0) > 0 && (
                <section className="cc-policy-card cc-inv-composer" aria-labelledby="top-donors-heading">
                  <div className="cc-inv-composer__head">
                    <div>
                      <h2 id="top-donors-heading">Confirmed contributor summary</h2>
                      <p className="cc-policy-card__sub">
                        Verified totals grouped by donor across both monetary gifts and physical goods.
                      </p>
                    </div>
                  </div>
                  <div tabIndex={0} role="region" aria-labelledby="top-donors-heading" className="cc-table-wrap cc-inv-table-wrap">
                    <table className="cc-users-table cc-inv-table">
                      <thead>
                        <tr>
                          <th scope="col">Donor</th>
                          <th scope="col">Public alias &amp; mode</th>
                          <th scope="col" className="cc-inv-num-col">Money donated</th>
                          <th scope="col" className="cc-inv-num-col">Goods donated</th>
                          <th scope="col" className="cc-inv-num-col">Last contribution</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(ledger?.donorSummaries ?? []).map((donor) => (
                          <tr key={donor.donorKey}>
                            <th scope="row" className="cc-inv-item-cell">
                              <span className="cc-inv-item-cell__name">{donor.donorName}</span>
                              {donor.donorEmail && <span className="cc-inv-item-cell__sku">{donor.donorEmail}</span>}
                            </th>
                            <td data-label="Public alias & mode">
                              <div className="cc-inv-cat-cell">
                                <span>{donor.donorAlias ?? '—'}</span>
                                <span className="cc-inv-unit-tag">{fmtEnum(donor.privacyMode)}</span>
                              </div>
                            </td>
                            <td data-label="Money donated" className="cc-inv-num-cell">
                              <strong>{fmtKes(donor.confirmedMoneyTotal)}</strong>
                              <span className="cc-inv-item-cell__desc">
                                {donor.confirmedMoneyCount}{' '}
                                {donor.confirmedMoneyCount === 1 ? 'transaction' : 'transactions'}
                              </span>
                            </td>
                            <td data-label="Goods donated" className="cc-inv-num-cell">
                              {donor.confirmedGoodsDonations > 0 ? (
                                <>
                                  <strong>
                                    {fmtCount(donor.confirmedGoodsUnits)}{' '}
                                    {donor.confirmedGoodsUnits === 1 ? 'unit' : 'units'}
                                  </strong>
                                  <span className="cc-inv-item-cell__desc">
                                    {donor.confirmedGoodsDonations}{' '}
                                    {donor.confirmedGoodsDonations === 1 ? 'handover' : 'handovers'}
                                  </span>
                                </>
                              ) : (
                                <span className="cc-inv-muted">None</span>
                              )}
                            </td>
                            <td data-label="Last contribution" className="cc-inv-num-cell">
                              <span className="cc-inv-muted">{fmtDate(donor.lastContributionAt)}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          </div>

          {/* TAB 2: MONEY IN */}
          <div
            role="tabpanel"
            id={`${baseId}-panel-moneyIn`}
            aria-labelledby={`${baseId}-tab-moneyIn`}
            hidden={activeTab !== 'moneyIn'}
          >
            {moneyInView === 'donors' ? (
              filteredDonors.length === 0 ? (
                <div className="cc-inv-empty-state">
                  <h3>No confirmed donors yet</h3>
                  <p>Once donations are confirmed or reconciled, per-donor contribution totals will appear here.</p>
                </div>
              ) : (
                <div tabIndex={0} role="region" aria-label="Donations grouped by donor" className="cc-table-wrap cc-inv-table-wrap">
                  <table className="cc-users-table cc-inv-table">
                    <thead>
                      <tr>
                        <th scope="col">Donor</th>
                        <th scope="col">Public identity</th>
                        <th scope="col" className="cc-inv-num-col">Confirmed money</th>
                        <th scope="col" className="cc-inv-num-col">Money gifts</th>
                        <th scope="col" className="cc-inv-num-col">Goods units</th>
                        <th scope="col" className="cc-inv-num-col">Last activity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDonors.map((donor) => (
                        <tr key={donor.donorKey}>
                          <th scope="row" className="cc-inv-item-cell">
                            <span className="cc-inv-item-cell__name">{donor.donorName}</span>
                            {donor.donorEmail && <span className="cc-inv-item-cell__sku">{donor.donorEmail}</span>}
                          </th>
                          <td data-label="Public identity">
                            <div className="cc-inv-cat-cell">
                              <span>{donor.donorAlias ?? '—'}</span>
                              <span className="cc-inv-unit-tag">{fmtEnum(donor.privacyMode)}</span>
                            </div>
                          </td>
                          <td data-label="Confirmed money" className="cc-inv-num-cell">
                            <strong>{fmtKes(donor.confirmedMoneyTotal)}</strong>
                          </td>
                          <td data-label="Money gifts" className="cc-inv-num-cell">
                            {fmtCount(donor.confirmedMoneyCount)}
                          </td>
                          <td data-label="Goods units" className="cc-inv-num-cell">
                            {donor.confirmedGoodsUnits > 0 ? fmtCount(donor.confirmedGoodsUnits) : '—'}
                          </td>
                          <td data-label="Last activity" className="cc-inv-num-cell">
                            <span className="cc-inv-muted">{fmtDate(donor.lastContributionAt)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredMoneyIn.length === 0 ? (
              <div className="cc-inv-empty-state">
                <h3>No monetary donations found</h3>
                <p>No money donation records match your current search or status filter.</p>
              </div>
            ) : (
              <div tabIndex={0} role="region" aria-label="Monetary donations received" className="cc-table-wrap cc-inv-table-wrap">
                <table className="cc-users-table cc-inv-table">
                  <thead>
                    <tr>
                      <th scope="col">Donor</th>
                      <th scope="col">Reference</th>
                      <th scope="col">Channel</th>
                      <th scope="col">Purpose</th>
                      <th scope="col" className="cc-inv-num-col">Amount</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="cc-inv-num-col">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMoneyIn.map((row) => (
                      <tr key={row.id}>
                        <th scope="row" className="cc-inv-item-cell">
                          <span className="cc-inv-item-cell__name">{row.donorName}</span>
                          <span className="cc-inv-item-cell__sku">
                            {row.donorEmail || row.donorAlias || '—'}
                          </span>
                        </th>
                        <td data-label="Reference">
                          <code className="cc-inv-code">{row.reference}</code>
                          {(row.providerReceipt || row.trackingId) && (
                            <span className="cc-inv-item-cell__sku">
                              {row.providerReceipt || row.trackingId}
                            </span>
                          )}
                        </td>
                        <td data-label="Channel">{fmtEnum(row.channel)}</td>
                        <td data-label="Purpose">{fmtEnum(row.purpose)}</td>
                        <td data-label="Amount" className="cc-inv-num-cell">
                          <strong>{fmtKes(row.amount, row.currency)}</strong>
                        </td>
                        <td data-label="Status">
                          <span className={statusPillClass(row.status)}>
                            <span className="cc-status-pill__dot" aria-hidden="true" />
                            <span>{fmtEnum(row.status)}</span>
                          </span>
                        </td>
                        <td data-label="Date" className="cc-inv-num-cell">
                          <span className="cc-inv-muted">{fmtDate(row.confirmedAt ?? row.createdAt)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* TAB 3: FUNDS OUT & STUDENTS */}
          <div
            role="tabpanel"
            id={`${baseId}-panel-moneyOut`}
            aria-labelledby={`${baseId}-tab-moneyOut`}
            hidden={activeTab !== 'moneyOut'}
          >
            {moneyOutView === 'disbursements' ? (
              filteredDisbursements.length === 0 ? (
                <div className="cc-inv-empty-state">
                  <h3>No student fund disbursements recorded yet</h3>
                  <p>
                    Once approved student assistance applications are disbursed by Finance, every payout, recipient student, and transaction reference will appear here.
                    {(ledger?.moneyOut.applications.length ?? 0) > 0 &&
                      ` There are currently ${ledger?.moneyOut.applications.length} student funding requests in the pipeline.`}
                  </p>
                  {(ledger?.moneyOut.applications.length ?? 0) > 0 && (
                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                      onClick={() => setMoneyOutView('applications')}
                    >
                      View {ledger?.moneyOut.applications.length} student funding requests
                    </button>
                  )}
                </div>
              ) : (
                <div tabIndex={0} role="region" aria-label="Funds disbursed to students" className="cc-table-wrap cc-inv-table-wrap">
                  <table className="cc-users-table cc-inv-table">
                    <thead>
                      <tr>
                        <th scope="col">Student</th>
                        <th scope="col">Application &amp; type</th>
                        <th scope="col">Destination / Provider</th>
                        <th scope="col" className="cc-inv-num-col">Amount</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="cc-inv-num-col">Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredDisbursements.map((row) => (
                        <tr key={row.id}>
                          <th scope="row" className="cc-inv-item-cell">
                            <span className="cc-inv-item-cell__name">{row.studentName}</span>
                            <span className="cc-inv-item-cell__sku">
                              {row.registrationNumber} · {row.programme}
                            </span>
                          </th>
                          <td data-label="Application & type">
                            <div className="cc-inv-cat-cell">
                              <code className="cc-inv-code">{row.applicationReference}</code>
                              <span className="cc-inv-unit-tag">{fmtEnum(row.applicationType)}</span>
                            </div>
                            <span className="cc-inv-item-cell__desc">{row.semester}</span>
                          </td>
                          <td data-label="Destination / Provider">
                            <span>{row.destination}</span>
                            <span className="cc-inv-item-cell__sku">
                              {row.provider}
                              {row.providerTransactionId ? ` · ${row.providerTransactionId}` : ''}
                            </span>
                          </td>
                          <td data-label="Amount" className="cc-inv-num-cell">
                            <strong>{fmtKes(row.amount, row.currency)}</strong>
                          </td>
                          <td data-label="Status">
                            <span className={statusPillClass(row.status)}>
                              <span className="cc-status-pill__dot" aria-hidden="true" />
                              <span>{fmtEnum(row.status)}</span>
                            </span>
                          </td>
                          <td data-label="Date" className="cc-inv-num-cell">
                            <span className="cc-inv-muted">
                              {fmtDate(row.completedAt ?? row.initiatedAt ?? row.createdAt)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredApplications.length === 0 ? (
              <div className="cc-inv-empty-state">
                <h3>No student funding applications found</h3>
                <p>No student assistance requests match your search.</p>
              </div>
            ) : (
              <div tabIndex={0} role="region" aria-label="Student funding requests" className="cc-table-wrap cc-inv-table-wrap">
                <table className="cc-users-table cc-inv-table">
                  <thead>
                    <tr>
                      <th scope="col">Student</th>
                      <th scope="col">Reference</th>
                      <th scope="col">Type &amp; semester</th>
                      <th scope="col" className="cc-inv-num-col">Requested</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="cc-inv-num-col">Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredApplications.map((row) => (
                      <tr key={row.id}>
                        <th scope="row" className="cc-inv-item-cell">
                          <span className="cc-inv-item-cell__name">{row.studentName}</span>
                          <span className="cc-inv-item-cell__sku">
                            {row.registrationNumber} · {row.programme}
                          </span>
                        </th>
                        <td data-label="Reference">
                          <code className="cc-inv-code">{row.reference}</code>
                        </td>
                        <td data-label="Type & semester">
                          <div className="cc-inv-cat-cell">
                            <span className="cc-inv-unit-tag">{formatSupportType(row.type)}</span>
                            <span className="cc-inv-muted">{row.semester}</span>
                          </div>
                        </td>
                        <td data-label="Requested" className="cc-inv-num-cell">
                          <strong>
                            {row.type === 'GOODS'
                              ? formatApplicationRequest(row)
                              : fmtKes(row.requestedAmount, row.currency)}
                          </strong>
                        </td>
                        <td data-label="Status">
                          <span className={statusPillClass(row.status)}>
                            <span className="cc-status-pill__dot" aria-hidden="true" />
                            <span>{fmtEnum(row.status)}</span>
                          </span>
                        </td>
                        <td data-label="Submitted" className="cc-inv-num-cell">
                          <span className="cc-inv-muted">{fmtDate(row.submittedAt ?? row.createdAt)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* TAB 4: GOODS IN STORE */}
          <div
            role="tabpanel"
            id={`${baseId}-panel-store`}
            aria-labelledby={`${baseId}-tab-store`}
            hidden={activeTab !== 'store'}
          >
            {storeView === 'byItem' ? (
              filteredStoreItems.length === 0 ? (
                <div className="cc-inv-empty-state">
                  <h3>No goods currently in the store</h3>
                  <p>Confirmed physical donations automatically book stock batches into store locations and appear here.</p>
                </div>
              ) : (
                <div tabIndex={0} role="region" aria-label="Goods currently in store by item" className="cc-table-wrap cc-inv-table-wrap">
                  <table className="cc-users-table cc-inv-table">
                    <thead>
                      <tr>
                        <th scope="col">Item</th>
                        <th scope="col">Category</th>
                        <th scope="col">Store location</th>
                        <th scope="col" className="cc-inv-num-col">Received</th>
                        <th scope="col" className="cc-inv-num-col">Available</th>
                        <th scope="col" className="cc-inv-num-col">Reserved</th>
                        <th scope="col" className="cc-inv-num-col">Issued out</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredStoreItems.map((row) => (
                        <tr key={row.itemId}>
                          <th scope="row" className="cc-inv-item-cell">
                            <span className="cc-inv-item-cell__name">{row.itemName}</span>
                            <span className="cc-inv-item-cell__sku">
                              {row.sku} · {row.batchCount} {row.batchCount === 1 ? 'batch' : 'batches'}
                            </span>
                          </th>
                          <td data-label="Category">
                            <div className="cc-inv-cat-cell">
                              <span>{row.categoryName}</span>
                              <code className="cc-inv-code">{row.categoryCode}</code>
                            </div>
                          </td>
                          <td data-label="Store location">{row.locations.join(', ')}</td>
                          <td data-label="Received" className="cc-inv-num-cell">
                            {fmtCount(row.receivedQuantity)} {row.unit}
                          </td>
                          <td data-label="Available" className="cc-inv-num-cell">
                            <strong className="cc-flow-available">
                              {fmtCount(row.availableQuantity)} {row.unit}
                            </strong>
                          </td>
                          <td data-label="Reserved" className="cc-inv-num-cell">
                            {row.reservedQuantity > 0 ? `${fmtCount(row.reservedQuantity)} ${row.unit}` : '0'}
                          </td>
                          <td data-label="Issued out" className="cc-inv-num-cell">
                            {row.issuedQuantity > 0 ? `${fmtCount(row.issuedQuantity)} ${row.unit}` : '0'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : storeView === 'batches' ? (
              filteredBatches.length === 0 ? (
                <div className="cc-inv-empty-state">
                  <h3>No stock batches recorded</h3>
                  <p>Individual batches appear here with donor and store location traceability.</p>
                </div>
              ) : (
                <div tabIndex={0} role="region" aria-label="Inventory batches in store" className="cc-table-wrap cc-inv-table-wrap">
                  <table className="cc-users-table cc-inv-table">
                    <thead>
                      <tr>
                        <th scope="col">Batch</th>
                        <th scope="col">Item</th>
                        <th scope="col">Location</th>
                        <th scope="col">Donated by</th>
                        <th scope="col" className="cc-inv-num-col">Available / Received</th>
                        <th scope="col">Status</th>
                        <th scope="col" className="cc-inv-num-col">Received</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredBatches.map((batch) => (
                        <tr key={batch.id}>
                          <th scope="row" className="cc-inv-item-cell">
                            <code className="cc-inv-code">{batch.batchNumber}</code>
                          </th>
                          <td data-label="Item">
                            <span className="cc-inv-item-cell__name">{batch.itemName}</span>
                            <span className="cc-inv-item-cell__desc">{batch.categoryName}</span>
                          </td>
                          <td data-label="Location">{batch.locationName}</td>
                          <td data-label="Donated by">
                            <span>{batch.donorName}</span>
                            {batch.sourceDonationRef && (
                              <span className="cc-inv-item-cell__sku">{batch.sourceDonationRef}</span>
                            )}
                          </td>
                          <td data-label="Available / Received" className="cc-inv-num-cell">
                            <strong>{fmtCount(batch.availableQuantity)}</strong> / {fmtCount(batch.receivedQuantity)}{' '}
                            {batch.unit}
                          </td>
                          <td data-label="Status">
                            <span className={statusPillClass(batch.status)}>
                              <span className="cc-status-pill__dot" aria-hidden="true" />
                              <span>{fmtEnum(batch.status)}</span>
                            </span>
                          </td>
                          <td data-label="Received" className="cc-inv-num-cell">
                            <span className="cc-inv-muted">{fmtDate(batch.receivedAt)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : filteredMovements.length === 0 ? (
              <div className="cc-inv-empty-state">
                <h3>No stock movements recorded</h3>
                <p>Receipts, student issuances, reservations, and stock adjustments are logged here.</p>
              </div>
            ) : (
              <div tabIndex={0} role="region" aria-label="Append-only stock movements" className="cc-table-wrap cc-inv-table-wrap">
                <table className="cc-users-table cc-inv-table">
                  <thead>
                    <tr>
                      <th scope="col">Movement</th>
                      <th scope="col">Item &amp; batch</th>
                      <th scope="col">Location</th>
                      <th scope="col" className="cc-inv-num-col">Qty</th>
                      <th scope="col" className="cc-inv-num-col">Balance after</th>
                      <th scope="col">Reference / Reason</th>
                      <th scope="col" className="cc-inv-num-col">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMovements.map((move) => (
                      <tr key={move.id}>
                        <td data-label="Movement">
                          <span className="cc-inv-unit-tag">{fmtEnum(move.type)}</span>
                        </td>
                        <th scope="row" className="cc-inv-item-cell">
                          <span className="cc-inv-item-cell__name">{move.itemName}</span>
                          <span className="cc-inv-item-cell__sku">{move.batchNumber}</span>
                        </th>
                        <td data-label="Location">{move.locationName}</td>
                        <td data-label="Qty" className="cc-inv-num-cell">
                          <strong>
                            {fmtCount(move.quantity)} {move.unit}
                          </strong>
                        </td>
                        <td data-label="Balance after" className="cc-inv-num-cell">
                          {fmtCount(move.availableAfter)} {move.unit}
                        </td>
                        <td data-label="Reference / Reason">
                          <span>{move.reason || fmtEnum(move.referenceType)}</span>
                        </td>
                        <td data-label="Timestamp" className="cc-inv-num-cell">
                          <span className="cc-inv-muted">{fmtDate(move.createdAt)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* TAB 5: GOODS DONATED IN */}
          <div
            role="tabpanel"
            id={`${baseId}-panel-goodsIn`}
            aria-labelledby={`${baseId}-tab-goodsIn`}
            hidden={activeTab !== 'goodsIn'}
          >
            {filteredGoodsIn.length === 0 ? (
              <div className="cc-inv-empty-state">
                <h3>No physical goods donations found</h3>
                <p>No physical donation receipts match your current filter.</p>
              </div>
            ) : (
              <div tabIndex={0} role="region" aria-label="Physical goods donated in" className="cc-table-wrap cc-inv-table-wrap">
                <table className="cc-users-table cc-inv-table">
                  <thead>
                    <tr>
                      <th scope="col">Donor</th>
                      <th scope="col">Reference</th>
                      <th scope="col">Items donated</th>
                      <th scope="col" className="cc-inv-num-col">Units</th>
                      <th scope="col">Recorded by</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="cc-inv-num-col">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGoodsIn.map((row) => (
                      <tr key={row.id}>
                        <th scope="row" className="cc-inv-item-cell">
                          <span className="cc-inv-item-cell__name">{row.donorName}</span>
                          <span className="cc-inv-item-cell__sku">{row.donorEmail || row.donorAlias || 'Walk-in'}</span>
                        </th>
                        <td data-label="Reference">
                          <code className="cc-inv-code">{row.reference}</code>
                        </td>
                        <td data-label="Items donated">{row.itemsSummary}</td>
                        <td data-label="Units" className="cc-inv-num-cell">
                          <strong>{fmtCount(row.totalUnits)}</strong>
                        </td>
                        <td data-label="Recorded by">{row.recordedBy}</td>
                        <td data-label="Status">
                          <span className={statusPillClass(row.status)}>
                            <span className="cc-status-pill__dot" aria-hidden="true" />
                            <span>{fmtEnum(row.status)}</span>
                          </span>
                        </td>
                        <td data-label="Date" className="cc-inv-num-cell">
                          <span className="cc-inv-muted">{fmtDate(row.confirmedAt ?? row.createdAt)}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* TAB 6: GOODS GIVEN OUT TO STUDENTS */}
          <div
            role="tabpanel"
            id={`${baseId}-panel-goodsOut`}
            aria-labelledby={`${baseId}-tab-goodsOut`}
            hidden={activeTab !== 'goodsOut'}
          >
            {filteredGoodsOut.length === 0 ? (
              <div className="cc-inv-empty-state">
                <h3>No goods issued to students yet</h3>
                <p>
                  When students collect goods through the clerk desk, every issued item, quantity, batch number, and recipient student will appear here.
                </p>
              </div>
            ) : (
              <div tabIndex={0} role="region" aria-label="Goods issued to students" className="cc-table-wrap cc-inv-table-wrap">
                <table className="cc-users-table cc-inv-table">
                  <thead>
                    <tr>
                      <th scope="col">Student</th>
                      <th scope="col">Reference</th>
                      <th scope="col">Items issued</th>
                      <th scope="col" className="cc-inv-num-col">Units</th>
                      <th scope="col">Handled by</th>
                      <th scope="col">Status</th>
                      <th scope="col" className="cc-inv-num-col">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredGoodsOut.map((row) => (
                      <tr key={row.id}>
                        <th scope="row" className="cc-inv-item-cell">
                          <span className="cc-inv-item-cell__name">{row.studentName}</span>
                          <span className="cc-inv-item-cell__sku">
                            {row.registrationNumber} · {row.programme}
                          </span>
                        </th>
                        <td data-label="Reference">
                          <code className="cc-inv-code">{row.reference}</code>
                          <span className="cc-inv-item-cell__desc">{row.semester}</span>
                        </td>
                        <td data-label="Items issued">
                          <span>{row.itemsSummary}</span>
                          {row.lines.length > 0 && (
                            <span className="cc-inv-item-cell__sku">
                              Batches: {row.lines.map((line) => line.batchNumber).join(', ')}
                            </span>
                          )}
                        </td>
                        <td data-label="Units" className="cc-inv-num-cell">
                          <strong>{fmtCount(row.totalUnits)}</strong>
                        </td>
                        <td data-label="Handled by">{row.releasedBy || row.recordedBy}</td>
                        <td data-label="Status">
                          <span className={statusPillClass(row.status)}>
                            <span className="cc-status-pill__dot" aria-hidden="true" />
                            <span>{fmtEnum(row.status)}</span>
                          </span>
                        </td>
                        <td data-label="Date" className="cc-inv-num-cell">
                          <span className="cc-inv-muted">
                            {fmtDate(row.releasedAt ?? row.confirmedAt ?? row.reservedAt ?? row.createdAt)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      <footer className="cc-health-note">
        <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
        <span>
          Super Admin operational view — all monetary inflows, disbursements, store stock balances, and student issuances are read directly from PostgreSQL ledger tables
          {ledger?.generatedAt ? ` (synced ${fmtDate(ledger.generatedAt)}).` : '.'}
        </span>
      </footer>
    </main>
  );
}
