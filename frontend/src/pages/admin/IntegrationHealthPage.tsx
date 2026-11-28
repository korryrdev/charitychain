import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  HardDrive,
  Landmark,
  Link2,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { adminApi } from '../../features/administration/services/admin.api';

interface DependencyItem {
  status?: string;
  mode?: string;
  label?: string;
}

interface IntegrationHealthResponse {
  status?: string;
  service?: string;
  checkedAt?: string;
  dependencies?: Record<string, DependencyItem | string>;
}

const SERVICE_META: readonly {
  key: string;
  title: string;
  detail: string;
  icon: LucideIcon;
}[] = [
  { key: 'database', title: 'PostgreSQL ledger', detail: 'Core relational storage and audit logs', icon: Database },
  { key: 'ipfs', title: 'IPFS pinning', detail: 'Encrypted student & case evidence storage', icon: HardDrive },
  { key: 'mpesa', title: 'M-Pesa / Daraja', detail: 'Mobile money inflows and disbursements', icon: Smartphone },
  { key: 'bank', title: 'Bank channels', detail: 'Bank settlement and deposit ingestion', icon: Landmark },
  { key: 'sms', title: 'SMS gateway', detail: 'Physical gift and pickup confirmations', icon: MessageSquare },
  { key: 'chainlink', title: 'Blockchain anchor', detail: 'Tamper-evident digest verification', icon: Link2 },
];

function resolveStatusInfo(raw: DependencyItem | string | undefined): {
  label: string;
  tone: 'ok' | 'muted' | 'warn';
  note?: string;
} {
  if (!raw) return { label: 'Standby', tone: 'muted' };
  const status = typeof raw === 'string' ? raw : raw.status ?? 'standby';
  const mode = typeof raw === 'string' ? undefined : raw.mode;
  const normalized = status.toLowerCase();

  if (normalized === 'ok' || normalized === 'ready' || normalized === 'enabled') {
    return {
      label: normalized === 'ok' || normalized === 'ready' ? 'Healthy' : 'Enabled',
      tone: 'ok',
      note: mode ? `Mode: ${mode}` : undefined,
    };
  }
  if (normalized === 'unavailable' || normalized === 'degraded') {
    return { label: 'Unavailable', tone: 'warn' };
  }
  return {
    label: 'Standby',
    tone: 'muted',
    note: mode ? `Provider: ${mode}` : 'Disabled in environment',
  };
}

function formatCheckedTime(iso?: string): string {
  if (!iso) return 'Just checked';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Just checked';
  return `Checked at ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
}

export function IntegrationHealthPage() {
  const [data, setData] = useState<IntegrationHealthResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetchStatus = useCallback(async (): Promise<IntegrationHealthResponse> => {
    try {
      return (await adminApi.integrationsHealth()) as IntegrationHealthResponse;
    } catch {
      try {
        return (await adminApi.health()) as IntegrationHealthResponse;
      } catch {
        return { status: 'unavailable' };
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchStatus().then((res) => {
      if (active) setData(res);
    });
    return () => {
      active = false;
    };
  }, [fetchStatus]);

  const handleRefresh = async () => {
    setRefreshing(true);
    const next = await fetchStatus();
    setData(next);
    setRefreshing(false);
  };

  const overall = (data?.status ?? 'checking').toLowerCase();
  const isHealthy = overall === 'ok' || overall === 'ready';
  const isChecking = data === null;

  return (
    <main className="portal-page admin-page access-workspace health-workspace">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Integration health</p>
          <h1>Service availability</h1>
          <p className="cc-policy-lead">
            Live readiness and sanitized integration states without exposing API keys or callback secrets.
          </p>
        </div>

        <button
          type="button"
          className="cc-btn cc-btn--secondary cc-btn--sm"
          onClick={handleRefresh}
          disabled={refreshing || isChecking}
        >
          <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
          <span>{refreshing ? 'Checking…' : 'Check now'}</span>
        </button>
      </header>

      <section
        className={`cc-health-hero ${isChecking ? '' : isHealthy ? 'is-ok' : 'is-warn'}`}
        aria-live="polite"
      >
        <div className="cc-health-hero__left">
          <span className="cc-health-hero__icon" aria-hidden="true">
            {isHealthy || isChecking ? <CheckCircle2 size={20} strokeWidth={2} /> : <TriangleAlert size={20} strokeWidth={2} />}
          </span>
          <div>
            <h2>
              {isChecking
                ? 'Checking system availability…'
                : isHealthy
                  ? 'Core services operational'
                  : 'Service degraded'}
            </h2>
            <p>
              {data?.service ?? 'charitychain-api'} · {formatCheckedTime(data?.checkedAt)}
            </p>
          </div>
        </div>
        <span className={`cc-health-pill ${isHealthy ? 'is-ok' : isChecking ? 'is-muted' : 'is-warn'}`}>
          {isChecking ? 'Checking' : data?.status ?? 'ok'}
        </span>
      </section>

      <section className="cc-health-grid" aria-label="Configured integrations">
        {SERVICE_META.map((item) => {
          const Icon = item.icon;
          const info = resolveStatusInfo(data?.dependencies?.[item.key]);
          return (
            <article key={item.key} className="cc-health-card">
              <div className="cc-health-card__top">
                <span className="cc-health-card__icon" aria-hidden="true">
                  <Icon size={18} strokeWidth={1.85} />
                </span>
                <span className={`cc-health-pill is-${info.tone}`}>{info.label}</span>
              </div>
              <h3>{item.title}</h3>
              <p>{info.note ?? item.detail}</p>
            </article>
          );
        })}
      </section>

      <footer className="cc-health-note">
        <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
        <span>
          Credentials, webhook secrets, and signing keys stay isolated on the server and are never sent to the browser.
        </span>
      </footer>
    </main>
  );
}
