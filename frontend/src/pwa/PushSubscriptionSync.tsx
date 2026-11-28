import { useEffect, useState } from 'react';
import { useAuth } from '../context/useAuth';
import { syncPushSubscription } from '../hooks/usePushNotifications';
import { useI18n } from '../i18n/useI18n';

// Service worker message when the browser changed the subscription
// (pushsubscriptionchange in public/push-sw.js). The SW does not have the CSRF token,
// so it is the app that sends the new subscription to the backend.
const RESYNC_MESSAGE = 'pmaxing-push-resync';

// Mounted once (AppRouter). Keeps the push subscription of this device
// linked to the signed-in account and in the current language: on opening the app, on switching
// account or language, and when the service worker says the subscription changed.
// Renders nothing and never asks for permission (that only happens on a click).
export default function PushSubscriptionSync() {
  const { isAuthenticated, user } = useAuth();
  const { lang } = useI18n();
  const userId = isAuthenticated ? user?.id : undefined;
  const [resyncCount, setResyncCount] = useState(0);

  useEffect(() => {
    if (!userId) return;
    // After an SW notice it always sends, even with the same endpoint.
    syncPushSubscription(userId, lang, resyncCount > 0).catch((err: unknown) => {
      console.error('Failed to sync the push subscription:', err);
    });
  }, [userId, lang, resyncCount]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return undefined;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown } | null;
      if (data && data.type === RESYNC_MESSAGE) setResyncCount((n) => n + 1);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

  return null;
}
