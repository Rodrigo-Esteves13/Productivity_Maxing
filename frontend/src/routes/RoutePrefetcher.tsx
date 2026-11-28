import { useEffect } from 'react';
import { useAuth } from '../context/useAuth';
import { canPrefetch, whenIdle } from '../lib/lazyWithPreload';
import { PRIMARY_PAGES } from './pages';

// After signing in, in the browser idle time, preloads the most used
// pages: the first visit to each one no longer shows the skeleton. None of this
// runs with "data saver" or a 2G network.
export default function RoutePrefetcher() {
  const { isAuthenticated } = useAuth();
  useEffect(() => {
    if (!isAuthenticated || !canPrefetch()) return;
    return whenIdle(() => {
      for (const page of PRIMARY_PAGES) void page.preload().catch(() => undefined);
    });
  }, [isAuthenticated]);
  return null;
}
