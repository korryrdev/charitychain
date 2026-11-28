import { Link } from 'react-router-dom';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Coins,
  Eye,
  GraduationCap,
  HeartHandshake,
  Network,
  Package,
  Plug,
  RefreshCw,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { adminApi } from '../../features/administration/services/admin.api';
import { getErrorMessage } from '../../services/errorMapper';

interface AdminOverview {
  users: number;
  activeStudents: number;
  applications: number;
  disbursements: number;
  goodsCollections: number;
  auditEvents: number;
  openAnomalies: number;
  availableInventoryUnits: number;
  confirmedMoneyDonations: number;
  confirmedMoneyValue: string | number;
  verifiedPhysicalDonations: number;
  malkiaCases?: number;
  donationLots?: number;
  pendingBankDeposits?: number;
}

interface AdminDashboardState {
  loading: boolean;
  refreshing: boolean;
  overview: AdminOverview | null;
  error: string | null;
}

interface WorkspaceLinkItem {
  to: string;
  title: string;
  description: string;
  icon: typeof Users;
  badge?: (data: AdminOverview | null) => string | null;
}

const fmtCount = (value: number | string | null | undefined): string =>
  Number(value ?? 0).toLocaleString();

const plural = (count: number | undefined, singular: string, pluralWord = `${singular}s`): string =>
  `${fmtCount(count)} ${(count ?? 0) === 1 ? singular : pluralWord}`;

const WORKSPACES: ReadonlyArray<WorkspaceLinkItem> = [
  {
    to: '/admin/users',
    title: 'Users and access',
    description: 'Create accounts, assign exact permissions, suspend access, and retain responsibility.',
    icon: Users,
    badge: (d) => (d ? plural(d.users, 'account') : null),
  },
  {
    to: '/admin/policies',
    title: 'Policies and governance',
    description: 'Set versioned rules for vetting, approvals, goods collection, and accountability.',
    icon: SlidersHorizontal,
  },
  {
    to: '/admin/university',
    title: 'University records',
    description: 'Inspect verified MUST student registry entries (CTxxx/xxxxxx/yy), academic status, and account links.',
    icon: GraduationCap,
    badge: (d) => (d ? `${fmtCount(d.activeStudents)} active` : null),
  },
  {
    to: '/admin/donor-identity',
    title: 'Donor identity reveal',
    description: 'Review masked donor references and perform audited justification-backed identity disclosures.',
    icon: Eye,
  },
  {
    to: '/admin/inventory',
    title: 'Goods and inventory',
    description: 'Configure accepted goods, collection limits, locations, and available stock.',
    icon: Boxes,
    badge: (d) => (d ? plural(d.availableInventoryUnits, 'unit') : null),
  },
  {
    to: '/admin/integrations',
    title: 'Payments and integrations',
    description: 'Monitor channels, callbacks, reconciliation, and operational provider health.',
    icon: Plug,
  },
  {
    to: '/admin/security',
    title: 'Audit and security',
    description: 'Review retained activity, incidents, access changes, and forensic safeguards.',
    icon: Shield,
    badge: (d) => (d && d.openAnomalies > 0 ? `${fmtCount(d.openAnomalies)} open` : null),
  },
  {
    to: '/app/cases',
    title: 'Malkia Web3 workspace',
    description: 'Manage student aid cases, 2-of-3 EIP-712 signing, bank deposits, fund flow DAG, and reports.',
    icon: Network,
    badge: (d) => (d && d.malkiaCases !== undefined ? plural(d.malkiaCases, 'case') : null),
  },
];

export function AdminDashboardPage() {
  const [state, setState] = useState<AdminDashboardState>({
    loading: true,
    refreshing: false,
    overview: null,
    error: null,
  });

  useEffect(() => {
    let active = true;
    adminApi
      .overview()
      .then(({ overview }) => {
        if (!active) return;
        setState({
          loading: false,
          refreshing: false,
          overview: overview as AdminOverview,
          error: null,
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState((prev) => ({
          loading: false,
          refreshing: false,
          overview: prev.overview,
          error: getErrorMessage(error, 'Failed to load operational overview.'),
        }));
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRefresh = useCallback(() => {
    setState((prev) => ({
      ...prev,
      refreshing: true,
      error: null,
    }));

    adminApi
      .overview()
      .then(({ overview }) =>
        setState({
          loading: false,
          refreshing: false,
          overview: overview as AdminOverview,
          error: null,
        })
      )
      .catch((error: unknown) =>
        setState((prev) => ({
          loading: false,
          refreshing: false,
          overview: prev.overview,
          error: getErrorMessage(error, 'Failed to load operational overview.'),
        }))
      );
  }, []);

  const data = state.overview;

  return (
    <main className="portal-page admin-page access-workspace overview-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Super administration</p>
          <h1>System overview</h1>
          <p className="cc-policy-lead">
            Monitor CharityChain&apos;s financial, student-support, inventory, and governance activity from one accountable control point.
          </p>
        </div>

        <div className="cc-alerts-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={handleRefresh}
            disabled={state.loading || state.refreshing}
          >
            <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
            <span>{state.refreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          <Link className="cc-btn cc-btn--primary cc-btn--sm" to="/admin/users">
            <Users size={15} strokeWidth={2} aria-hidden="true" />
            <span>Manage access</span>
          </Link>
        </div>
      </header>

      {state.error && (
        <div role="alert" className="cc-notice cc-notice--danger cc-access-banner">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <p>{state.error}</p>
        </div>
      )}

      {state.loading ? (
        <section className="cc-policy-card">
          <p className="cc-registry-muted">Loading the operational overview…</p>
        </section>
      ) : (
        <>
          <section className="cc-overview-kpis" aria-label="System impact summary">
            <article className="cc-policy-stat cc-policy-stat--primary">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Confirmed contributions</span>
                <Coins size={16} strokeWidth={1.9} aria-hidden="true" />
              </div>
              <strong className="cc-policy-stat__value">
                KES {fmtCount(data?.confirmedMoneyValue)}
              </strong>
              <p className="cc-policy-stat__sub">
                {plural(data?.confirmedMoneyDonations, 'confirmed money donation')}
              </p>
            </article>

            <article className="cc-policy-stat">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Students supported</span>
                <HeartHandshake size={16} strokeWidth={1.9} aria-hidden="true" />
              </div>
              <strong className="cc-policy-stat__value">{fmtCount(data?.disbursements)}</strong>
              <p className="cc-policy-stat__sub">
                {plural(data?.applications, 'application')}
                {data?.malkiaCases !== undefined
                  ? ` · ${plural(data.malkiaCases, 'Web3 case')}`
                  : ''}
              </p>
            </article>

            <article className="cc-policy-stat">
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Available goods</span>
                <Package size={16} strokeWidth={1.9} aria-hidden="true" />
              </div>
              <strong className="cc-policy-stat__value">
                {fmtCount(data?.availableInventoryUnits)}
              </strong>
              <p className="cc-policy-stat__sub">
                {plural(data?.goodsCollections, 'completed goods collection')}
              </p>
            </article>

            <article
              className={`cc-policy-stat${data?.openAnomalies ? ' cc-overview-stat--attention' : ''}`}
            >
              <div className="cc-policy-stat__head">
                <span className="cc-policy-stat__label">Requires attention</span>
                {data?.openAnomalies ? (
                  <ShieldAlert size={16} strokeWidth={1.9} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={16} strokeWidth={1.9} aria-hidden="true" />
                )}
              </div>
              <strong className="cc-policy-stat__value">{fmtCount(data?.openAnomalies)}</strong>
              <p className="cc-policy-stat__sub">
                {plural(data?.auditEvents, 'retained audit event')}
              </p>
            </article>
          </section>

          <section className="cc-overview-snapshot" aria-label="Current operational snapshot">
            <article className="cc-overview-snap-card">
              <div className="cc-overview-snap-card__head">
                <span>Active students</span>
                <strong>{fmtCount(data?.activeStudents)}</strong>
              </div>
              <p>Verified records available for consistent support assessment.</p>
            </article>

            <article className="cc-overview-snap-card">
              <div className="cc-overview-snap-card__head">
                <span>Verified physical donations</span>
                <strong>{fmtCount(data?.verifiedPhysicalDonations)}</strong>
              </div>
              <p>Confirmed handovers eligible for inventory reconciliation.</p>
            </article>

            <article className="cc-overview-snap-card">
              <div className="cc-overview-snap-card__head">
                <span>Registered accounts</span>
                <strong>{fmtCount(data?.users)}</strong>
              </div>
              <p>
                Accounts controlled through permissions, status, and audit history.
                {data?.pendingBankDeposits ? ` ${plural(data.pendingBankDeposits, 'bank deposit')} awaiting verification.` : ''}
              </p>
            </article>
          </section>
        </>
      )}

      <section className="cc-overview-areas" aria-labelledby="admin-areas-title">
        <div className="cc-overview-areas__intro">
          <p className="section-kicker">Administration</p>
          <h2 id="admin-areas-title">Manage each operational area</h2>
          <p className="cc-policy-lead">
            Open the focused workspace for the records and controls you need to manage.
          </p>
        </div>

        <div className="cc-overview-grid">
          {WORKSPACES.map((item) => {
            const Icon = item.icon;
            const badgeText = item.badge?.(data) ?? null;
            return (
              <Link to={item.to} key={item.to} className="cc-admin-card-link">
                <article className="cc-admin-card">
                  <header className="cc-admin-card__head">
                    <span className="cc-inv-card__icon" aria-hidden="true">
                      <Icon size={18} strokeWidth={1.9} />
                    </span>
                    {badgeText && <span className="cc-cases-cat">{badgeText}</span>}
                  </header>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                  <span className="cc-admin-card__cta">
                    <span>Open workspace</span>
                    <ArrowRight size={14} aria-hidden="true" />
                  </span>
                </article>
              </Link>
            );
          })}
        </div>
      </section>

      <aside className="cc-overview-boundary" aria-label="Governance boundary">
        <Shield size={18} strokeWidth={1.9} aria-hidden="true" />
        <div>
          <strong>Governance boundary</strong>
          <p>
            Administration controls access and configuration; it cannot replace committee approval, confirm unsupported money, release unconfirmed goods, alter provider evidence, or erase audit history.
          </p>
        </div>
      </aside>
    </main>
  );
}
