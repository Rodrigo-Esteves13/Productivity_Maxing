import { useCallback, useEffect, useState } from 'react';
import { getPushPublicKey, subscribePush, unsubscribePush } from '../api/pushService';
import { useI18n } from '../i18n/useI18n';

export type PushState = 'loading' | 'unsupported' | 'unconfigured' | 'blocked' | 'off' | 'on';

// The VAPID key comes in base64url; the browser wants bytes.
function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const isSupported = () =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

const WORKER_TIMEOUT_MS = 8000;

// `serviceWorker.ready` never resolves if there is no registered service
// worker (e.g. `npm run dev`, where the SW is off): without a limit, the
// button stayed stuck at "processing" forever and with no console error.
async function getActiveRegistration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing?.active) return existing;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('service-worker-timeout')), WORKER_TIMEOUT_MS);
  });
  try {
    return await Promise.race([navigator.serviceWorker.ready, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export type PushError = 'generic' | 'noWorker';

// Last subscription sent to the backend in this tab
// (account|endpoint|language). Avoids repeating the POST on every screen that
// mounts the hook.
let lastSyncedKey: string | null = null;

const syncKey = (userId: string, endpoint: string, lang: string) => `${userId}|${endpoint}|${lang}`;

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/**
 * Sends the subscription the browser already has to the backend again. The
 * backend row becomes this account's (the same browser may have been on
 * another account), takes the current app language and is recreated if the
 * backend deleted it (transient 404/410, browser key change,
 * pushsubscriptionchange). Without this the card said "ligado" and no notice
 * arrived.
 */
export async function syncPushSubscription(userId: string, lang: string, force = false): Promise<void> {
  if (!isSupported() || Notification.permission !== 'granted') return;
  const subscription = await currentSubscription();
  if (!subscription) return;
  const key = syncKey(userId, subscription.endpoint, lang);
  if (!force && key === lastSyncedKey) return;
  await subscribePush(subscription.toJSON(), lang);
  lastSyncedKey = key;
}

/**
 * On sign out: this device stops receiving this account's notifications
 * (deadline titles, friend names, reminders). Removes the backend row (needs
 * the session, so it runs before logout) and cancels the browser
 * subscription even if the request fails: the dead endpoint returns 410 and
 * the backend deletes it on the next send. Returns whether there was a
 * subscription.
 */
export async function unsubscribeThisDevice(): Promise<boolean> {
  lastSyncedKey = null;
  if (!isSupported()) return false;
  const subscription = await currentSubscription();
  if (!subscription) return false;
  try {
    await unsubscribePush(subscription.endpoint);
  } finally {
    await subscription.unsubscribe();
  }
  return true;
}

export function usePushNotifications() {
  const { lang } = useI18n();
  const [state, setState] = useState<PushState>('loading');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<PushError | null>(null);

  const refresh = useCallback(async () => {
    if (!isSupported()) return setState('unsupported');
    try {
      const key = await getPushPublicKey();
      if (!key) return setState('unconfigured');
      if (Notification.permission === 'denied') return setState('blocked');
      const registration = await navigator.serviceWorker.getRegistration();
      const existing = await registration?.pushManager.getSubscription();
      setState(existing && Notification.permission === 'granted' ? 'on' : 'off');
    } catch {
      setState('off');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Returns the final state (null if it failed): the prompt on app entry needs
  // to know whether to close or show the error.
  const enable = useCallback(async (): Promise<PushState | null> => {
    setIsBusy(true);
    setError(null);
    const finish = (next: PushState) => {
      setState(next);
      return next;
    };
    try {
      const key = await getPushPublicKey();
      if (!key) return finish('unconfigured');
      // The permission request MUST originate from a user click.
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return finish(permission === 'denied' ? 'blocked' : 'off');
      const registration = await getActiveRegistration();
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(key),
        }));
      await subscribePush(subscription.toJSON(), lang);
      lastSyncedKey = null;
      return finish('on');
    } catch (err) {
      console.error('Failed to enable notifications:', err);
      setError(err instanceof Error && err.message === 'service-worker-timeout' ? 'noWorker' : 'generic');
      return null;
    } finally {
      setIsBusy(false);
    }
  }, [lang]);

  const disable = useCallback(async () => {
    setIsBusy(true);
    setError(null);
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await unsubscribePush(subscription.endpoint);
        await subscription.unsubscribe();
      }
      lastSyncedKey = null;
      setState('off');
    } catch (err) {
      console.error('Failed to disable notifications:', err);
      setError('generic');
    } finally {
      setIsBusy(false);
    }
  }, []);

  return { state, isBusy, error, enable, disable };
}
