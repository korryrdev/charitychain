import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  HandHeart,
  Mail,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { notificationsApi } from '../../features/notifications/services/notifications.api';
import { getErrorMessage } from '../../services/errorMapper';

export interface NotificationItem {
  id: string;
  channel?: string;
  templateCode?: string;
  title?: string | null;
  body: string;
  status: string;
  sentAt?: string | null;
  deliveredAt?: string | null;
  createdAt: string;
}

interface NotificationsApiResponse {
  notifications?: NotificationItem[];
}

const dateTime = (value: string | null | undefined): string => {
  if (!value) return 'Pending delivery';
  try {
    return new Intl.DateTimeFormat('en-KE', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  } catch {
    return value;
  }
};

function statusTone(status: string): 'success' | 'warning' | 'danger' | 'info' {
  const norm = status.toUpperCase();
  if (norm === 'DELIVERED' || norm === 'SENT') return 'success';
  if (norm === 'FAILED') return 'danger';
  if (norm === 'SENDING' || norm === 'QUEUED') return 'warning';
  return 'info';
}

function channelIcon(channel?: string) {
  const norm = channel?.toUpperCase();
  if (norm === 'SMS') return <MessageSquare size={14} aria-hidden="true" />;
  if (norm === 'EMAIL') return <Mail size={14} aria-hidden="true" />;
  return <Bell size={14} aria-hidden="true" />;
}

export function DonorNotificationsPage() {
  const [filter, setFilter] = useState<'ALL' | 'DELIVERED' | 'SYSTEM'>('ALL');

  const {
    data,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery<NotificationsApiResponse>({
    queryKey: ['donor-notifications'],
    queryFn: async () => (await notificationsApi.mine()) as NotificationsApiResponse,
    staleTime: 30_000,
  });

  const rawNotifications = useMemo(() => data?.notifications ?? [], [data]);

  const notifications = useMemo(() => {
    if (filter === 'DELIVERED') {
      return rawNotifications.filter(
        (n) => n.status.toUpperCase() === 'DELIVERED' || n.status.toUpperCase() === 'SENT'
      );
    }
    if (filter === 'SYSTEM') {
      return rawNotifications.filter(
        (n) => n.templateCode?.toUpperCase().includes('SECURITY') || n.templateCode?.toUpperCase().includes('AUTH')
      );
    }
    return rawNotifications;
  }, [rawNotifications, filter]);

  const loadError = error ? getErrorMessage(error, 'Unable to load notifications.') : null;

  return (
    <main className="portal-page donor-page access-workspace donor-notifications-page">
      <header className="cc-access-header">
        <div>
          <p className="section-kicker">Donation updates</p>
          <h1>Stay informed about your contributions.</h1>
          <p className="cc-policy-lead">
            Confirmation, correction, allocation, reconciliation, recognition, and account-security messages are recorded here when they are sent to your donor account.
          </p>
        </div>

        <div className="cc-donor-header-actions">
          <button
            type="button"
            className="cc-btn cc-btn--secondary cc-btn--sm"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw
              size={15}
              strokeWidth={2}
              className={isFetching ? 'cc-spin' : undefined}
              aria-hidden="true"
            />
            <span>{isFetching ? 'Refreshing…' : 'Refresh'}</span>
          </button>

          <Link to="/donor" className="cc-btn cc-btn--secondary cc-btn--sm">
            <HandHeart size={15} strokeWidth={2} aria-hidden="true" />
            <span>Donor dashboard</span>
          </Link>
        </div>
      </header>

      {loadError && (
        <div role="alert" className="cc-notice cc-notice--danger cc-access-banner">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <p>{loadError}</p>
        </div>
      )}

      <div className="cc-filter-pills" role="group" aria-label="Filter notifications">
        <button
          type="button"
          className={`cc-filter-pill ${filter === 'ALL' ? 'is-active' : ''}`}
          onClick={() => setFilter('ALL')}
        >
          All updates ({rawNotifications.length})
        </button>
        <button
          type="button"
          className={`cc-filter-pill ${filter === 'DELIVERED' ? 'is-active' : ''}`}
          onClick={() => setFilter('DELIVERED')}
        >
          Delivered
        </button>
        <button
          type="button"
          className={`cc-filter-pill ${filter === 'SYSTEM' ? 'is-active' : ''}`}
          onClick={() => setFilter('SYSTEM')}
        >
          System &amp; Security
        </button>
      </div>

      {isLoading ? (
        <p className="cc-registry-muted" role="status">
          Loading notifications…
        </p>
      ) : notifications.length === 0 ? (
        <div className="cc-cases-empty">
          <span className="cc-empty__icon" aria-hidden="true">
            <Bell size={24} strokeWidth={1.6} />
          </span>
          <h3>There are no donation updates yet.</h3>
          <p>
            When payments reconcile, goods are verified, or lots are disbursed to campus cases, you will see notifications logged here.
          </p>
          <Link to="/donor/donate" className="cc-btn cc-btn--primary cc-btn--sm">
            Make a donation
          </Link>
        </div>
      ) : (
        <div className="cc-notification-list" role="feed" aria-label="Donation updates list">
          {notifications.map((item) => {
            const tone = statusTone(item.status);
            return (
              <article key={item.id} className="cc-policy-card cc-notification-card">
                <div className="cc-notification-card__head">
                  <div className="cc-notification-card__title-row">
                    <span
                      className={`cc-notification-card__icon cc-notification-card__icon--${tone}`}
                      aria-hidden="true"
                    >
                      {tone === 'success' ? (
                        <CheckCircle2 size={16} strokeWidth={2} />
                      ) : tone === 'danger' ? (
                        <AlertTriangle size={16} strokeWidth={2} />
                      ) : (
                        <Clock size={16} strokeWidth={2} />
                      )}
                    </span>
                    <div>
                      <h2>{item.title ?? 'CharityChain update'}</h2>
                      <small className="cc-notification-card__time">
                        {dateTime(item.deliveredAt ?? item.sentAt ?? item.createdAt)}
                      </small>
                    </div>
                  </div>

                  <div className="cc-notification-card__meta">
                    {item.channel && (
                      <span className="cc-notification-card__channel">
                        {channelIcon(item.channel)}
                        <span>{item.channel}</span>
                      </span>
                    )}
                    <span className={`cc-status-pill cc-status-pill--${tone}`}>
                      {item.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                </div>

                <div className="cc-notification-card__body">
                  <p>{item.body}</p>
                </div>

                {item.templateCode && (
                  <footer className="cc-notification-card__footer">
                    <span className="cc-notification-card__code">
                      <ShieldCheck size={13} aria-hidden="true" />
                      <span>{item.templateCode}</span>
                    </span>
                  </footer>
                )}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
