import { useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { CircleHelp } from 'lucide-react';
import { useFeedbackUnread } from '../../features/feedback/hooks/useFeedbackUnread';
import { authStore } from '../../store/auth.store';
import { ContextualHelpDrawer, type HelpDrawerTab } from './ContextualHelpDrawer';

/** Floating "?" button that opens the contextual help & cross-role feedback drawer. */
export function HelpFab() {
  const { pathname } = useLocation();
  const { session } = useSyncExternalStore(authStore.subscribe, authStore.get);
  const authenticated = Boolean(session?.user);
  const { unreadCount, recipientOptions } = useFeedbackUnread(authenticated);
  const [open, setOpen] = useState(false);
  const [initialTab, setInitialTab] = useState<HelpDrawerTab>('help');

  const handleOpen = () => {
    setInitialTab(authenticated && unreadCount > 0 ? 'feedback' : 'help');
    setOpen(true);
  };

  const buttonLabel =
    authenticated && unreadCount > 0
      ? `Open screen help and feedback (${unreadCount} unread)`
      : 'Open screen help';

  return (
    <>
      <button
        type="button"
        className="cc-fab"
        aria-label={buttonLabel}
        aria-expanded={open}
        onClick={handleOpen}
      >
        <CircleHelp size={24} strokeWidth={1.75} aria-hidden="true" />
        {authenticated && unreadCount > 0 && (
          <span
            className="cc-fab__badge"
            data-testid="feedback-unread-badge"
            aria-hidden="true"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>
      <ContextualHelpDrawer
        open={open}
        onClose={() => setOpen(false)}
        pathname={pathname}
        initialTab={initialTab}
        unreadCount={unreadCount}
        recipientOptions={recipientOptions}
      />
    </>
  );
}
