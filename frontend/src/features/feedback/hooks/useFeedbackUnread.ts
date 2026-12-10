import { useCallback, useEffect, useState } from 'react';
import { feedbackApi, type FeedbackRecipientOption, type FeedbackRoleGroup } from '../services/feedback.api';

export const FEEDBACK_CHANGED_EVENT = 'charitychain:feedback-changed';

export interface FeedbackChangedDetail {
  unreadCount?: number;
}

export function notifyFeedbackChanged(unreadCount?: number) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<FeedbackChangedDetail>(FEEDBACK_CHANGED_EVENT, {
      detail: { unreadCount },
    }),
  );
}

const POLL_INTERVAL_MS = 20_000;

export interface UseFeedbackUnreadResult {
  unreadCount: number;
  userRoleGroup: FeedbackRoleGroup | null;
  recipientOptions: FeedbackRecipientOption[];
  loading: boolean;
  refresh: () => Promise<void>;
}

/**
 * Tracks the signed-in user's unread cross-role feedback count and allowed recipient groups.
 * Automatically stays silent when `enabled` is false (unauthenticated routes / isolated tests).
 */
export function useFeedbackUnread(enabled: boolean): UseFeedbackUnreadResult {
  const [unreadCount, setUnreadCount] = useState(0);
  const [userRoleGroup, setUserRoleGroup] = useState<FeedbackRoleGroup | null>(null);
  const [recipientOptions, setRecipientOptions] = useState<FeedbackRecipientOption[]>([]);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const meta = await feedbackApi.meta();
      setUnreadCount(Math.max(0, Number(meta?.unreadCount ?? 0)));
      setUserRoleGroup(meta?.userRoleGroup ?? null);
      setRecipientOptions(Array.isArray(meta?.recipientOptions) ? meta.recipientOptions : []);
    } catch {
      // Silently preserve last known state on transient network errors
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setUnreadCount(0);
      setUserRoleGroup(null);
      setRecipientOptions([]);
      setLoading(false);
      return;
    }

    let cancelled = false;

    const load = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      await refresh();
    };

    void load();

    const timer = window.setInterval(() => {
      void load();
    }, POLL_INTERVAL_MS);

    const handleFocus = () => {
      void refresh();
    };

    const handleChanged = (event: Event) => {
      const custom = event as CustomEvent<FeedbackChangedDetail>;
      if (typeof custom.detail?.unreadCount === 'number') {
        setUnreadCount(Math.max(0, custom.detail.unreadCount));
      } else {
        void refresh();
      }
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener(FEEDBACK_CHANGED_EVENT, handleChanged);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener(FEEDBACK_CHANGED_EVENT, handleChanged);
    };
  }, [enabled, refresh]);

  return {
    unreadCount,
    userRoleGroup,
    recipientOptions,
    loading,
    refresh,
  };
}
