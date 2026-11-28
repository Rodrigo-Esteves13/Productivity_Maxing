import { useEffect, useState } from 'react';

/**
 * Detects whether the browser is online/offline through navigator.onLine + the
 * 'online'/'offline' events. Used by OfflineBanner so the user is never left
 * confusing cached (stale) data with current API data.
 */
export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
