import { useCallback, useEffect, useRef, useState } from 'react';
import { clerkOverviewApi, type ClerkOverview } from '../services/clerkOverview.api';

const REFRESH_MS = 60_000;

/**
 * Loads the clerk dashboard figures and keeps them fresh: it re-checks every minute while the tab is
 * visible and again whenever the clerk returns to the tab. A failed refresh keeps the last good
 * figures on screen instead of blanking the page.
 */
export function useClerkOverview() {
  const [overview, setOverview] = useState<ClerkOverview | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const next = await clerkOverviewApi.overview();
      if (!mounted.current) return;
      setOverview(next);
      setError(null);
    } catch (cause: unknown) {
      if (mounted.current) setError(cause);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    const runFetch = () => {
      clerkOverviewApi
        .overview()
        .then((next) => {
          if (!mounted.current) return;
          setOverview(next);
          setError(null);
        })
        .catch((cause: unknown) => {
          if (mounted.current) setError(cause);
        })
        .finally(() => {
          if (mounted.current) setLoading(false);
        });
    };

    runFetch();
    const refreshIfVisible = () => {
      if (!document.hidden) runFetch();
    };
    const timer = window.setInterval(refreshIfVisible, REFRESH_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
    };
  }, []);

  return { overview, error, loading, refresh };
}
