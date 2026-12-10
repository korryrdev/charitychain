import { useCallback, useEffect, useMemo, useState } from 'react';
import { clerkOverviewApi, type ClerkOverview } from '../services/clerkOverview.api';

export const CLERK_TASKS_CHANGED_EVENT = 'charitychain:clerk-tasks-changed';

export const CLERK_OVERVIEW_PERMISSIONS: readonly string[] = Object.freeze([
  'physical-donation:record',
  'physical-donation:inspect',
  'confirmation:manage',
  'inventory:read',
  'inventory:manage',
  'goods-collection:record',
  'goods-collection:release',
]);

export interface ClerkTaskNotificationItem {
  to: string;
  label: string;
  description: string;
  count: number;
}

export function notifyClerkTasksChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CLERK_TASKS_CHANGED_EVENT));
  }
}

const POLL_MS = 20_000;

export function useClerkTaskBadges(enabled: boolean, allowedRoutes?: readonly string[]) {
  const [overview, setOverview] = useState<ClerkOverview | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    if (!enabled) return;
    setLoading(true);
    clerkOverviewApi
      .overview()
      .then((data) => setOverview(data))
      .catch(() => {
        /* keep previous badge counts if a transient poll fails */
      })
      .finally(() => setLoading(false));
  }, [enabled]);

  useEffect(() => {
    if (!enabled) {
      setOverview(null);
      return;
    }
    load();

    const interval = window.setInterval(() => {
      if (!document.hidden) load();
    }, POLL_MS);

    const onChanged = () => load();
    const onFocus = () => {
      if (!document.hidden) load();
    };

    window.addEventListener(CLERK_TASKS_CHANGED_EVENT, onChanged);
    window.addEventListener('focus', onFocus);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener(CLERK_TASKS_CHANGED_EVENT, onChanged);
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled, load]);

  const { badges, items, totalPending } = useMemo(() => {
    if (!enabled || !overview) {
      return { badges: {} as Record<string, number>, items: [] as ClerkTaskNotificationItem[], totalPending: 0 };
    }

    const canSee = (route: string) => !allowedRoutes || allowedRoutes.includes(route);

    const receiveCount = canSee('/clerk/receive') ? Number(overview.declarations?.open ?? 0) : 0;
    const confirmationsCount = canSee('/clerk/confirmations')
      ? Number(overview.receipts?.awaitingDonorConfirmation ?? 0) +
        Number(overview.receipts?.readyForInspection ?? 0)
      : 0;
    const collectionsCount = canSee('/clerk/collections')
      ? Number(overview.collections?.awaitingRelease ?? 0)
      : 0;
    const reconciliationCount = canSee('/clerk/reconciliation')
      ? Number(overview.receipts?.depositPending ?? 0)
      : 0;

    const nextBadges: Record<string, number> = {};
    const nextItems: ClerkTaskNotificationItem[] = [];

    if (receiveCount > 0) {
      nextBadges['/clerk/receive'] = receiveCount;
      nextItems.push({
        to: '/clerk/receive',
        label: 'Receive donation',
        description: `${receiveCount} donor pledge${receiveCount === 1 ? '' : 's'} waiting for verification`,
        count: receiveCount,
      });
    }
    if (confirmationsCount > 0) {
      nextBadges['/clerk/confirmations'] = confirmationsCount;
      nextItems.push({
        to: '/clerk/confirmations',
        label: 'Confirmations & inspection',
        description: `${confirmationsCount} receipt${confirmationsCount === 1 ? '' : 's'} awaiting confirmation or inspection`,
        count: confirmationsCount,
      });
    }
    if (collectionsCount > 0) {
      nextBadges['/clerk/collections'] = collectionsCount;
      nextItems.push({
        to: '/clerk/collections',
        label: 'Student collections',
        description: `${collectionsCount} student handover${collectionsCount === 1 ? '' : 's'} ready to release`,
        count: collectionsCount,
      });
    }
    if (reconciliationCount > 0) {
      nextBadges['/clerk/reconciliation'] = reconciliationCount;
      nextItems.push({
        to: '/clerk/reconciliation',
        label: 'Daily reconciliation',
        description: `${reconciliationCount} cash receipt${reconciliationCount === 1 ? '' : 's'} awaiting deposit match`,
        count: reconciliationCount,
      });
    }

    const total = nextItems.reduce((sum, item) => sum + item.count, 0);
    return { badges: nextBadges, items: nextItems, totalPending: total };
  }, [allowedRoutes, enabled, overview]);

  return { badges, items, totalPending, loading, refresh: load };
}
