import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CircleHelp, MessageSquare, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { FeedbackPanel } from '../../features/feedback/components/FeedbackPanel';
import { type FeedbackRecipientOption } from '../../features/feedback/services/feedback.api';
import { getContextualHelp } from '../../features/help/helpData';
import { useOverlay } from '../../hooks/useOverlay';
import { authStore } from '../../store/auth.store';

export type HelpDrawerTab = 'help' | 'feedback';

export interface ContextualHelpDrawerProps {
  open: boolean;
  onClose: () => void;
  pathname?: string;
  initialTab?: HelpDrawerTab;
  unreadCount?: number;
  recipientOptions?: FeedbackRecipientOption[];
}

/** Controlled right-hand drawer describing the current screen + cross-role feedback & replies. */
export function ContextualHelpDrawer({
  open,
  onClose,
  pathname = '/',
  initialTab = 'help',
  unreadCount = 0,
  recipientOptions = [],
}: ContextualHelpDrawerProps) {
  const panelRef = useRef<HTMLElement>(null);
  const { session } = useSyncExternalStore(authStore.subscribe, authStore.get);
  const authenticated = Boolean(session?.user);
  const [activeTab, setActiveTab] = useState<HelpDrawerTab>(
    authenticated ? initialTab : 'help',
  );
  const [liveUnread, setLiveUnread] = useState(unreadCount);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);
  useOverlay(panelRef, open, onClose);

  useEffect(() => {
    setLiveUnread(unreadCount);
  }, [unreadCount]);

  useEffect(() => {
    if (open) {
      setActiveTab(authenticated ? initialTab : 'help');
    }
  }, [open, authenticated, initialTab]);

  if (!open) return null;
  const help = getContextualHelp(pathname);
  const showingFeedback = authenticated && activeTab === 'feedback';

  return (
    <div className="cc-overlay cc-overlay--end" onMouseDown={onClose}>
      <aside
        ref={panelRef}
        className="cc-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Contextual help"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="cc-drawer__header">
          <span className="cc-drawer__badge" aria-hidden="true">
            {showingFeedback ? (
              <MessageSquare size={20} strokeWidth={1.75} />
            ) : (
              <CircleHelp size={20} strokeWidth={1.75} />
            )}
          </span>
          <div>
            <p className="cc-eyebrow">
              {showingFeedback ? 'Cross-role messaging' : 'Help for this screen'}
            </p>
            <h2 className="cc-drawer__title">
              {showingFeedback ? 'Feedback & replies' : help.title}
            </h2>
          </div>
          <button
            type="button"
            className="cc-icon-btn"
            aria-label="Close help"
            data-autofocus
            onClick={onClose}
          >
            <X size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </header>

        {authenticated && (
          <nav className="cc-drawer__tabs" role="tablist" aria-label="Help and feedback tabs">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'help'}
              className={`cc-drawer__tab${activeTab === 'help' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('help')}
            >
              <CircleHelp size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Screen help</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'feedback'}
              className={`cc-drawer__tab${activeTab === 'feedback' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('feedback')}
            >
              <MessageSquare size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Feedback</span>
              {liveUnread > 0 && (
                <span
                  className="cc-drawer__tab-badge"
                  data-testid="drawer-feedback-unread-badge"
                  aria-label={`${liveUnread} unread feedback`}
                >
                  {liveUnread > 99 ? '99+' : liveUnread}
                </span>
              )}
            </button>
          </nav>
        )}

        {showingFeedback ? (
          <div className="cc-drawer__body cc-drawer__body--feedback">
            <FeedbackPanel
              pathname={pathname}
              currentUserId={session?.user?.id}
              initialRecipientOptions={recipientOptions}
              onUnreadCountChange={setLiveUnread}
            />
          </div>
        ) : (
          <>
            <div className="cc-drawer__body">
              <p className="cc-callout">{help.summary}</p>

              <section>
                <h3 className="cc-drawer__heading">What to do here</h3>
                <ol className="cc-steps">
                  {help.steps.map((step: string, index: number) => (
                    <li key={step}>
                      <span className="cc-steps__num" aria-hidden="true">
                        {index + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </section>

              {help.links?.length > 0 && (
                <section>
                  <h3 className="cc-drawer__heading">Related</h3>
                  <ul className="cc-linklist">
                    {help.links.map((item: { to: string; label: string }) => (
                      <li key={item.to}>
                        <Link to={item.to} onClick={onClose}>
                          <span>{item.label}</span>
                          <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="cc-feedback" aria-label="Was this helpful?">
                <span>Was this helpful?</span>
                {feedback ? (
                  <span role="status" className="cc-feedback__thanks">
                    Thanks for the feedback.
                  </span>
                ) : (
                  <span className="cc-feedback__buttons">
                    <button
                      type="button"
                      className="cc-icon-btn"
                      aria-label="Yes, helpful"
                      onClick={() => setFeedback('up')}
                    >
                      <ThumbsUp size={16} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="cc-icon-btn"
                      aria-label="No, not helpful"
                      onClick={() => setFeedback('down')}
                    >
                      <ThumbsDown size={16} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </span>
                )}
              </section>
            </div>

            <footer className="cc-drawer__footer">
              {authenticated ? (
                <button
                  type="button"
                  className="cc-btn cc-btn--primary cc-btn--block"
                  onClick={() => setActiveTab('feedback')}
                >
                  <MessageSquare size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Send or view feedback{liveUnread > 0 ? ` (${liveUnread} unread)` : ''}</span>
                </button>
              ) : (
                <Link className="cc-btn cc-btn--primary cc-btn--block" to="/contact" onClick={onClose}>
                  Contact support
                </Link>
              )}
              <div className="cc-drawer__links">
                <Link to="/help" onClick={onClose}>
                  Help center
                </Link>
                <Link to="/faq" onClick={onClose}>
                  FAQ
                </Link>
                <Link to="/complaints" onClick={onClose}>
                  Complaints &amp; appeals
                </Link>
                <Link to="/report-fraud" onClick={onClose}>
                  Report fraud
                </Link>
              </div>
            </footer>
          </>
        )}
      </aside>
    </div>
  );
}
