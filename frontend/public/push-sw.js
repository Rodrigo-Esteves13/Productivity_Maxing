/* Web Push handlers, imported by the vite-plugin-pwa service worker
 * (workbox.importScripts: ['push-sw-config.js', 'push-sw.js'] in vite.config.ts).
 * The server sends JSON { title, body, url, tag, sentAt } and, on medication
 * reminders for ONE intake, { actions, actionToken } for the "Tomei" button. */

// "Tomei" (taken) button of the medication reminders. The SW has no session cookie
// or CSRF token: the credential is the actionToken of the push itself, signed
// by the backend and only marking that intake (POST /wellbeing/medications/dose-action).
const DOSE_ACTION = 'taken';
const DOSE_ACTION_PATH = '/wellbeing/medications/dose-action';
const DOSE_ACTION_TAGS = ['medicationDue', 'medicationsDue', 'medicationFollowUp'];
const DOSE_ACTION_TOKEN_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const MAX_DOSE_ACTION_TOKEN_LENGTH = 1024;
const MAX_ACTION_TITLE_LENGTH = 40;

// Base URL of the API, written at build time to push-sw-config.js (VITE_API_URL, see
// vite.config.ts). Never comes from the push. Only https (or http on localhost); without
// a valid value the button does not even appear.
function apiBaseUrl() {
  const raw = self.PMAXING_API_BASE_URL;
  if (typeof raw !== 'string' || raw === '') return null;
  try {
    const url = new URL(raw);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

// "Tomei" button of this push, or null. Only on medication notices, with a token
// shaped like a JWT and a label coming from the server (already translated).
function doseActionFrom(data, tag) {
  if (!DOSE_ACTION_TAGS.includes(tag) || !apiBaseUrl()) return null;
  const token = data.actionToken;
  if (typeof token !== 'string' || token.length > MAX_DOSE_ACTION_TOKEN_LENGTH || !DOSE_ACTION_TOKEN_PATTERN.test(token)) {
    return null;
  }
  const action = Array.isArray(data.actions)
    ? data.actions.find((a) => a && a.action === DOSE_ACTION && typeof a.title === 'string' && a.title !== '')
    : null;
  return action ? { token, title: action.title.slice(0, MAX_ACTION_TITLE_LENGTH) } : null;
}

// Time to show: the send time (sentAt), not the arrival time. A notice that was
// waiting while the phone was offline must not look new. Invalid values
// or future ones fall back to "now".
function notificationTimestamp(sentAt) {
  const now = Date.now();
  return typeof sentAt === 'number' && Number.isFinite(sentAt) && sentAt > 0 && sentAt <= now ? sentAt : now;
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' ? data.title.slice(0, 120) : 'Productivity Maxing';
  const tag = typeof data.tag === 'string' ? data.tag : undefined;
  const options = {
    body: typeof data.body === 'string' ? data.body.slice(0, 300) : '',
    tag,
    // With a tag, a new notice replaces the old one still in the tray; without
    // renotify the browser did it without sound or vibration (e.g. the 20:00
    // reminder replacing the 08:00 one).
    renotify: Boolean(tag),
    // Only paths of the app itself: '/x' yes, '//host' (external URL without scheme) no.
    data: { url: typeof data.url === 'string' && /^\/(?!\/)/.test(data.url) ? data.url : '/' },
    // icon: color logo (large image). badge: only the silhouette (Android uses
    // only the transparency; with the color logo a white square appeared).
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    timestamp: notificationTimestamp(data.sentAt),
  };
  const doseAction = doseActionFrom(data, tag);
  if (doseAction) {
    options.actions = [{ action: DOSE_ACTION, title: doseAction.title }];
    options.data.actionToken = doseAction.token;
  }
  // Tells the open windows to update right away (see useLiveRefresh.ts).
  const notifyClients = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clients) => clients.forEach((c) => c.postMessage({ type: 'pmaxing-push', tag: options.tag })));
  event.waitUntil(Promise.all([self.registration.showNotification(title, options), notifyClients]));
});

function openApp(path) {
  const target = new URL(path, self.location.origin).href;
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
    for (const client of clients) {
      if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
        client.navigate(target);
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  });
}

// Marks the intake with the push token. No cookies (credentials: 'omit'): the
// request is authorized only by the token. true if the backend confirmed (or already taken).
function takeDose(token) {
  const base = apiBaseUrl();
  if (!base) return Promise.resolve(false);
  return fetch(base + DOSE_ACTION_PATH, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  })
    .then((res) => res.ok)
    .catch(() => false);
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  // Only paths of the app itself (never an external URL coming from the payload).
  const path = data.url || '/';
  if (event.action === DOSE_ACTION && typeof data.actionToken === 'string') {
    // Success: the notification closes and the open windows update the list.
    // Failure (no network, expired token): opens the app to mark it by hand.
    event.waitUntil(
      takeDose(data.actionToken).then((ok) =>
        ok
          ? self.clients
              .matchAll({ type: 'window', includeUncontrolled: true })
              .then((clients) => clients.forEach((c) => c.postMessage({ type: 'pmaxing-push', tag: 'medicationTaken' })))
          : openApp(path),
      ),
    );
    return;
  }
  event.waitUntil(openApp(path));
});

// The browser swapped the subscription (Firefox, or renewed key/endpoint): without
// this the old endpoint gave 410, the backend deleted it and reminders stopped
// while the card said "on". The SW has no CSRF token to talk to the
// API, so it subscribes again (if the browser did not) and asks the open
// windows to send the subscription (PushSubscriptionSync.tsx). With no window
// open, the app sends it the next time it opens.
self.addEventListener('pushsubscriptionchange', (event) => {
  const oldOptions = event.oldSubscription && event.oldSubscription.options;
  const resubscribe = event.newSubscription
    ? Promise.resolve(event.newSubscription)
    : oldOptions && oldOptions.applicationServerKey
      ? self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: oldOptions.applicationServerKey,
        })
      : Promise.resolve(null);
  event.waitUntil(
    resubscribe
      .catch(() => null)
      .then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .then((clients) => clients.forEach((c) => c.postMessage({ type: 'pmaxing-push-resync' }))),
  );
});
