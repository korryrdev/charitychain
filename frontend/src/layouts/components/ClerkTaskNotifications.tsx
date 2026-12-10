import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bell, CheckCircle2, RefreshCw } from 'lucide-react';
import type { ClerkTaskNotificationItem } from '../../features/clerk/hooks/useClerkTaskBadges';

export interface ClerkTaskNotificationsProps {
  items: readonly ClerkTaskNotificationItem[];
  totalPending: number;
  loading?: boolean;
  onRefresh?: () => void;
}

export function ClerkTaskNotifications({
  items,
  totalPending,
  loading = false,
  onRefresh,
}: ClerkTaskNotificationsProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const badgeText = totalPending > 99 ? '99+' : String(totalPending);

  return (
    <div className="cc-bell-wrap" ref={containerRef}>
      <button
        type="button"
        className={`cc-icon-btn cc-bell-trigger${totalPending > 0 ? ' has-pending' : ''}`}
        aria-label={
          totalPending > 0
            ? `Clerk task notifications, ${totalPending} pending`
            : 'Clerk task notifications, no pending tasks'
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
      >
        <Bell size={17} strokeWidth={2} aria-hidden="true" />
        {totalPending > 0 && (
          <span className="cc-bell-badge" aria-hidden="true">
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <div className="cc-bell-popover" role="dialog" aria-label="Pending clerk tasks">
          <header className="cc-bell-popover__head">
            <div>
              <strong>Pending clerk tasks</strong>
              <span>
                {totalPending > 0
                  ? `${totalPending} task${totalPending === 1 ? '' : 's'} need your attention`
                  : 'All caught up'}
              </span>
            </div>
            {onRefresh && (
              <button
                type="button"
                className="cc-icon-btn cc-bell-popover__refresh"
                aria-label="Refresh clerk task counts"
                disabled={loading}
                onClick={onRefresh}
              >
                <RefreshCw size={14} aria-hidden="true" className={loading ? 'is-spinning' : undefined} />
              </button>
            )}
          </header>

          {items.length === 0 ? (
            <div className="cc-bell-popover__empty">
              <CheckCircle2 size={20} aria-hidden="true" />
              <p>No pending donor pledges or desk handovers right now.</p>
            </div>
          ) : (
            <ul className="cc-bell-popover__list">
              {items.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="cc-bell-item"
                    onClick={() => setOpen(false)}
                  >
                    <div className="cc-bell-item__body">
                      <strong>{item.label}</strong>
                      <span>{item.description}</span>
                    </div>
                    <div className="cc-bell-item__right">
                      <span className="cc-bell-item__count">
                        {item.count > 99 ? '99+' : item.count}
                      </span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
