import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  FileText,
  Link2,
  Package,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { ErrorState } from '../../components/feedback/ErrorState';
import { usePermissions } from '../../features/authorization/hooks/usePermissions';
import { useClerkOverview } from '../../features/clerk/hooks/useClerkOverview';
import {
  clerkOverviewApi,
  type ClerkBlockchainOverview,
  type ClerkOverview,
  type ClerkReportFormat,
  type ClerkReportType,
} from '../../features/clerk/services/clerkOverview.api';
import { getErrorMessage } from '../../services/errorMapper';

function formatBlockchainNetwork(network: string): string {
  switch (network) {
    case 'polygon_amoy':
      return 'Polygon Amoy';
    case 'polygon':
      return 'Polygon Mainnet';
    default:
      return network || 'Localhost';
  }
}

function shortTxHash(hash: string): string {
  return hash.length > 16 ? `${hash.slice(0, 10)}…${hash.slice(-6)}` : hash;
}

function blockchainStatusLabel(chain: ClerkBlockchainOverview): string {
  if (!chain.enabled) return `Local DB ledger (${formatBlockchainNetwork(chain.network)} anchoring off)`;
  if (!chain.contractsConfigured) return `${formatBlockchainNetwork(chain.network)} contracts not configured`;
  return `Connected · ${formatBlockchainNetwork(chain.network)}`;
}

interface ActionCard {
  to: string;
  title: string;
  hint: string;
  visible: boolean;
  /** Headline figure; `attention` highlights work that is waiting on the clerk. */
  metric?: { value: number; label: string; attention?: boolean };
  chips?: { label: string; attention?: boolean }[];
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const readable = (value: string) => value.replaceAll('_', ' ').toLowerCase();
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-KE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function daysLeft(iso: string, now: number) {
  const days = Math.ceil((new Date(iso).getTime() - now) / 86_400_000);
  if (days <= 0) return 'expires today';
  return days === 1 ? '1 day left' : `${days} days left`;
}

const RECEIPT_PERMISSIONS = ['physical-donation:record', 'physical-donation:inspect', 'confirmation:manage'];
const INVENTORY_PERMISSIONS = ['inventory:read', 'inventory:manage'];
const COLLECTION_PERMISSIONS = ['goods-collection:record', 'goods-collection:release'];

/** Cards are shown by permission alone, so they never pop in or out while the figures load. */
function buildCards(
  overview: ClerkOverview | null,
  can: (permission: string) => boolean,
  canAny: (permissions: string[]) => boolean
): ActionCard[] {
  const { receipts, inventory, collections, declarations } = overview ?? {
    receipts: null,
    inventory: null,
    collections: null,
    declarations: null,
  };
  return [
    {
      to: '/clerk/receive',
      title: 'Receive donation',
      hint: 'Verify donor pledges as read-only — confirm if they align or reject with a reason',
      visible: can('physical-donation:record'),
      metric: receipts ? { value: receipts.recordedToday, label: 'recorded today' } : undefined,
      chips: declarations
        ? [
            ...(declarations.open > 0
              ? [{ label: `${declarations.open} pending declaration${declarations.open === 1 ? '' : 's'}`, attention: true }]
              : []),
            ...(declarations.rejected > 0
              ? [{ label: `${declarations.rejected} rejected -> Admin` }]
              : []),
          ]
        : undefined,
    },
    {
      to: '/clerk/confirmations',
      title: 'Pending donor confirmations',
      hint: 'Inspect and process confirmed entries',
      visible: canAny(RECEIPT_PERMISSIONS),
      metric: receipts
        ? { value: receipts.awaitingDonorConfirmation, label: 'awaiting the donor', attention: receipts.awaitingDonorConfirmation > 0 }
        : undefined,
      chips: receipts
        ? [
            ...(receipts.readyForInspection > 0
              ? [{ label: `${receipts.readyForInspection} ready to inspect`, attention: true }]
              : []),
            ...(receipts.awaitingAnotherInspector > 0
              ? [{ label: `${receipts.awaitingAnotherInspector} need another clerk to inspect` }]
              : []),
          ]
        : undefined,
    },
    {
      to: '/clerk/inventory',
      title: 'Inventory',
      hint: 'View batches and record justified adjustments',
      visible: canAny(INVENTORY_PERMISSIONS),
      metric: inventory ? { value: inventory.availableUnits, label: 'units available' } : undefined,
      chips: inventory
        ? [
            ...(inventory.expiringSoon > 0
              ? [{ label: `${inventory.expiringSoon} expiring soon`, attention: true }]
              : []),
            ...(inventory.lowStockItems > 0
              ? [{ label: `${plural(inventory.lowStockItems, 'item')} low`, attention: true }]
              : []),
          ]
        : undefined,
    },
    {
      to: '/clerk/collections',
      title: 'Student collections',
      hint: 'Release only student-confirmed collections',
      visible: canAny(COLLECTION_PERMISSIONS),
      metric: collections
        ? { value: collections.awaitingRelease, label: 'ready to release', attention: collections.awaitingRelease > 0 }
        : undefined,
      chips: collections && collections.awaitingStudentConfirmation > 0
        ? [{ label: `${collections.awaitingStudentConfirmation} awaiting the student` }]
        : undefined,
    },
    {
      to: '/clerk/reconciliation',
      title: 'Daily reconciliation',
      hint: 'Review deposits and movement exceptions',
      visible: canAny(RECEIPT_PERMISSIONS),
      metric: receipts
        ? { value: receipts.depositPending, label: 'cash awaiting deposit match', attention: receipts.depositPending > 0 }
        : undefined,
    },
    {
      to: '/clerk/rejected',
      title: 'Rejected entries',
      hint: 'Review corrections without altering history',
      visible: canAny(RECEIPT_PERMISSIONS),
      metric: receipts && overview
        ? { value: receipts.rejectedRecently, label: `rejected in ${overview.thresholds.rejectedWindowDays} days` }
        : undefined,
    },
  ];
}

interface ClerkReportCardSpec {
  type: ClerkReportType;
  tag: string;
  title: string;
  description: string;
  icon: typeof FileText;
  stat: (overview: ClerkOverview | null) => string | null;
}

const CLERK_REPORTS: ReadonlyArray<ClerkReportCardSpec> = [
  {
    type: 'intake',
    tag: 'Intake',
    title: 'Physical Donations & Intake Report',
    description:
      'All clerk-recorded goods and cash receipts with donor confirmation, inspection, and rejection status.',
    icon: Package,
    stat: (o) => (o?.receipts ? `${o.receipts.recordedToday} recorded today` : null),
  },
  {
    type: 'declarations',
    tag: 'Verification',
    title: 'Donor Declarations & Discrepancies',
    description:
      'Complete audit of donor-declared drop-offs, verified exact matches, and rejected mismatches escalated to Admin.',
    icon: ClipboardCheck,
    stat: (o) =>
      o?.declarations
        ? `${o.declarations.open} open · ${o.declarations.rejected} rejected`
        : null,
  },
  {
    type: 'inventory',
    tag: 'Warehouse',
    title: 'Inventory & Stock Batches Report',
    description:
      'Live batch quantities (received, available, reserved, issued), categories, and expiry dates.',
    icon: Boxes,
    stat: (o) =>
      o?.inventory ? `${o.inventory.availableUnits.toLocaleString('en-KE')} units available` : null,
  },
  {
    type: 'collections',
    tag: 'Handovers',
    title: 'Student Goods Collections Report',
    description:
      'Reserved, student-confirmed, and released student assistance goods collections with timestamps.',
    icon: FileText,
    stat: (o) =>
      o?.collections ? `${o.collections.releasedToday} released today` : null,
  },
];

export function ClerkDashboardPage() {
  const { hasPermission, hasAnyPermission } = usePermissions();
  const { overview, error, loading, refresh } = useClerkOverview();
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [downloadMessage, setDownloadMessage] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const cards = buildCards(overview, hasPermission, hasAnyPermission).filter((card) => card.visible);
  const now = overview ? new Date(overview.generatedAt).getTime() : 0;
  const stock = overview?.inventory;
  const recent = overview?.receipts?.recent ?? [];
  const blockchain = overview?.blockchain ?? null;
  const canViewBlockchainAudit = hasAnyPermission(['audit:read', 'evidence:read']);

  const handleDownloadReport = async (type: ClerkReportType, format: ClerkReportFormat) => {
    const key = `${type}:${format}`;
    setDownloadingKey(key);
    setDownloadError(null);
    setDownloadMessage(null);
    try {
      await clerkOverviewApi.downloadReport(type, format);
      setDownloadMessage(
        `Downloaded ${type} report (${format.toUpperCase()}) generated from live clerk records.`
      );
    } catch (cause: unknown) {
      setDownloadError(getErrorMessage(cause, 'Could not download clerk report.'));
    } finally {
      setDownloadingKey(null);
    }
  };

  return (
    <main className="portal-page clerk-page access-workspace clerk-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Clerk operations</p>
          <h1>Record, verify, and release with controls intact.</h1>
          <p className="cc-policy-lead">
            Every handover remains pending until the independent donor or student confirmation has
            succeeded. Your account cannot approve on their behalf.
          </p>
        </div>

        <div className="clerk-status-row" aria-live="polite">
          <span>
            {loading && !overview
              ? 'Loading live figures…'
              : overview
                ? `Live figures · updated ${when(overview.generatedAt)}`
                : 'Live figures are unavailable'}
          </span>
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void refresh()}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {error !== null && (
        <ErrorState
          title={overview ? 'Could not refresh the figures' : 'Could not load live figures'}
          error={error}
          onRetry={() => void refresh()}
        />
      )}

      <div className="clerk-action-grid">
        {cards.map((card) => (
          <Link key={card.to} to={card.to}>
            <strong>{card.title}</strong>
            <span>{card.hint}</span>
            {card.metric ? (
              <span className={`clerk-metric${card.metric.attention ? ' clerk-metric--attention' : ''}`}>
                <b>{card.metric.value.toLocaleString('en-KE')}</b> {card.metric.label}
              </span>
            ) : loading ? (
              <span className="clerk-metric clerk-metric--loading" aria-hidden="true">
                …
              </span>
            ) : null}
            {card.chips?.length ? (
              <span className="clerk-chips">
                {card.chips.map((chip) => (
                  <em key={chip.label} className={chip.attention ? 'clerk-chip clerk-chip--attention' : 'clerk-chip'}>
                    {chip.label}
                  </em>
                ))}
              </span>
            ) : null}
          </Link>
        ))}
      </div>

      {overview && (stock || recent.length > 0 || overview.receipts) && (
        <div className="clerk-panels">
          {stock && (
            <section className="clerk-panel" aria-labelledby="clerk-stock-heading">
              <h2 id="clerk-stock-heading">Stock needing attention</h2>
              {stock.lowStock.length === 0 && stock.expiring.length === 0 ? (
                <p className="muted">Nothing is running low or expiring within {overview.thresholds.expiryWindowDays} days.</p>
              ) : (
                <ul className="clerk-list">
                  {stock.lowStock.map((item) => (
                    <li key={`low-${item.itemId}`}>
                      <Link to="/clerk/inventory">
                        <strong>{item.name}</strong>
                        <span className="clerk-chip clerk-chip--attention">
                          {item.available === 0 ? 'out of stock' : `${item.available} ${item.unit} left`}
                        </span>
                      </Link>
                    </li>
                  ))}
                  {stock.expiring.map((batch) => (
                    <li key={`exp-${batch.batchId}`}>
                      <Link to="/clerk/inventory">
                        <strong>{batch.itemName}</strong>
                        <span className="clerk-chip clerk-chip--attention">
                          {batch.quantity} {batch.unit} · {daysLeft(batch.expiresAt, now)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <p className="clerk-panel__note">
                Low stock means {overview.thresholds.lowStockUnits} units or fewer in total.
              </p>
            </section>
          )}

          {overview.receipts && (
            <section className="clerk-panel" aria-labelledby="clerk-recent-heading">
              <h2 id="clerk-recent-heading">Recent receipts</h2>
              {recent.length === 0 ? (
                <p className="muted">No donations have been recorded yet.</p>
              ) : (
                <ul className="clerk-list">
                  {recent.map((receipt) => (
                    <li key={receipt.id}>
                      <Link to="/clerk/confirmations">
                        <strong>{receipt.donorName}</strong>
                        <span>
                          {readable(receipt.kind)} · {plural(receipt.lineCount, 'line')} · {when(receipt.createdAt)}
                        </span>
                        <span className="clerk-chip">{readable(receipt.status)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}

      <section className="cc-overview-reports clerk-reports-section" aria-labelledby="clerk-reports-heading">
        <div className="cc-overview-reports__head">
          <div>
            <p className="section-kicker">Clerk reports &amp; exports</p>
            <h2 id="clerk-reports-heading">Download operational clerk reports</h2>
            <p className="cc-policy-lead">
              Generate and download live PDF summaries or CSV spreadsheets for daily desk handovers,
              declaration discrepancy escalations, inventory counts, and student collections.
            </p>
          </div>
        </div>

        {downloadMessage && (
          <div role="status" className="cc-notice cc-notice--success cc-access-banner">
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
            <p>{downloadMessage}</p>
          </div>
        )}
        {downloadError && (
          <div role="alert" className="cc-notice cc-notice--danger cc-access-banner">
            <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
            <p>{downloadError}</p>
          </div>
        )}

        <div className="cc-reports-export-grid">
          {CLERK_REPORTS.map((report) => {
            const ReportIcon = report.icon;
            const statLabel = report.stat(overview);
            const pdfBusy = downloadingKey === `${report.type}:pdf`;
            const csvBusy = downloadingKey === `${report.type}:csv`;
            return (
              <article key={report.type} className="cc-report-export-card">
                <div className="cc-report-export-card__body">
                  <header className="cc-report-export-card__head">
                    <span className="cc-inv-card__icon" aria-hidden="true">
                      <ReportIcon size={18} strokeWidth={1.9} />
                    </span>
                    <div className="cc-report-export-card__tags">
                      <span className="cc-report-tag">{report.tag}</span>
                      {statLabel && <span className="cc-cases-cat">{statLabel}</span>}
                    </div>
                  </header>
                  <h3>{report.title}</h3>
                  <p>{report.description}</p>
                </div>
                <div className="cc-report-export-card__footer">
                  <span className="cc-report-export-card__meta">Live PDF &amp; CSV</span>
                  <div className="cc-report-export-card__actions">
                    <button
                      type="button"
                      className="cc-btn cc-btn--primary cc-btn--sm"
                      disabled={downloadingKey !== null}
                      onClick={() => void handleDownloadReport(report.type, 'pdf')}
                    >
                      <FileText size={14} strokeWidth={2} aria-hidden="true" />
                      <span>{pdfBusy ? 'Generating…' : 'Download PDF'}</span>
                    </button>
                    <button
                      type="button"
                      className="cc-btn cc-btn--secondary cc-btn--sm"
                      disabled={downloadingKey !== null}
                      onClick={() => void handleDownloadReport(report.type, 'csv')}
                    >
                      <FileSpreadsheet size={14} strokeWidth={2} aria-hidden="true" />
                      <span>{csvBusy ? 'Generating…' : 'Download CSV'}</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {blockchain && (
        <section
          className="clerk-panel clerk-blockchain-panel"
          aria-labelledby="clerk-blockchain-heading"
        >
          <div className="clerk-blockchain-panel__header">
            <div className="clerk-blockchain-panel__title">
              <ShieldCheck size={18} aria-hidden="true" />
              <h2 id="clerk-blockchain-heading">Blockchain ledger &amp; outbox sync</h2>
            </div>
            <span
              className={`clerk-chip${
                blockchain.enabled && blockchain.contractsConfigured
                  ? ' clerk-chip--ok'
                  : blockchain.failedAnchors + blockchain.failedOutbox > 0
                    ? ' clerk-chip--attention'
                    : ''
              }`}
            >
              {blockchainStatusLabel(blockchain)}
            </span>
          </div>

          <dl className="clerk-blockchain-metrics">
            <div>
              <dt>Anchored on-chain</dt>
              <dd>{blockchain.confirmedAnchors}</dd>
            </div>
            <div>
              <dt>Queued in outbox</dt>
              <dd>{blockchain.pendingAnchors + blockchain.queuedOutbox}</dd>
            </div>
            <div>
              <dt>Published events</dt>
              <dd>{blockchain.publishedOutbox}</dd>
            </div>
            <div>
              <dt>Sync failures</dt>
              <dd>{blockchain.failedAnchors + blockchain.failedOutbox}</dd>
            </div>
          </dl>

          <div className="clerk-blockchain-panel__footer">
            <p className="clerk-blockchain-panel__latest">
              {blockchain.latestAnchor?.transactionHash ? (
                <>
                  Latest anchor: <code>{shortTxHash(blockchain.latestAnchor.transactionHash)}</code> ·{' '}
                  {when(blockchain.latestAnchor.anchoredAt)}
                </>
              ) : (
                'Accepted physical goods and matched cash deposits queue donation.recorded into the outbox for on-chain anchoring.'
              )}
            </p>
            <div className="clerk-blockchain-panel__links">
              <Link to="/trace">
                <Link2 size={15} aria-hidden="true" />
                Verify receipt trace
              </Link>
              {canViewBlockchainAudit && (
                <Link to="/auditor/blockchain">Blockchain audit ledger</Link>
              )}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
