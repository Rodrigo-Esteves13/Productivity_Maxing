// End of block/break alerts: short sound and, if the person allowed it, a system
// notification (works with the tab in the background).

export type NotifyPermission = NotificationPermission | 'unsupported';

export function notifyPermission(): NotifyPermission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export async function requestNotifyPermission(): Promise<NotifyPermission> {
  if (notifyPermission() !== 'default') return notifyPermission();
  try {
    return await Notification.requestPermission();
  } catch {
    return notifyPermission();
  }
}

// Same tag for Focus alerts: the new one replaces the previous one instead of
// stacking. Clicking opens /focus (see notificationclick in public/push-sw.js).
const FOCUS_NOTIFICATION_TAG = 'pmaxing-focus';
const FOCUS_PATH = '/focus';

// `renotify` is not yet in the TypeScript lib.dom, but browsers accept it.
type AlertOptions = NotificationOptions & { renotify?: boolean };

function notifyViaConstructor(title: string, body: string): void {
  try {
    const options: AlertOptions = { body, tag: FOCUS_NOTIFICATION_TAG, renotify: true };
    const notification = new Notification(title, options);
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // No way to notify: the sound and the on screen card remain.
  }
}

// Through the service worker first: on Android and in the installed app, `new
// Notification` throws and the alert was silently lost.
export function notify(title: string, body: string): void {
  if (notifyPermission() !== 'granted') return;
  // renotify: the end of break alert replaces the end of block one (same
  // tag, requireInteraction keeps it in the tray); without this it came with no sound.
  const options: AlertOptions = {
    body,
    tag: FOCUS_NOTIFICATION_TAG,
    renotify: true,
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    requireInteraction: true,
    data: { url: FOCUS_PATH },
  };
  if (!('serviceWorker' in navigator)) {
    notifyViaConstructor(title, body);
    return;
  }
  navigator.serviceWorker
    .getRegistration()
    .then((registration) => {
      if (!registration?.active) throw new Error('no-service-worker');
      return registration.showNotification(title, options);
    })
    .catch(() => notifyViaConstructor(title, body));
}

// Alert sound: two beeps at 880 Hz (A5), the second 0.25 s later.
const CHIME_OFFSETS_S = [0, 0.25];
const CHIME_FREQUENCY_HZ = 880;
// Minimum gain > 0 because exponentialRamp does not accept zero.
const CHIME_SILENT_GAIN = 0.0001;
const CHIME_PEAK_GAIN = 0.2;
const CHIME_ATTACK_S = 0.02;
const CHIME_DECAY_S = 0.2;
const CHIME_STOP_S = 0.22;
// Closes the AudioContext after the last beep ends.
const CHIME_CLOSE_DELAY_MS = 800;

// Two short beeps. The AudioContext only plays after a user gesture
// (they clicked "Start" to get here); if blocked, fails silently.
export function playChime(): void {
  try {
    const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    CHIME_OFFSETS_S.forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = CHIME_FREQUENCY_HZ;
      gain.gain.setValueAtTime(CHIME_SILENT_GAIN, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(CHIME_PEAK_GAIN, ctx.currentTime + offset + CHIME_ATTACK_S);
      gain.gain.exponentialRampToValueAtTime(CHIME_SILENT_GAIN, ctx.currentTime + offset + CHIME_DECAY_S);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + CHIME_STOP_S);
    });
    setTimeout(() => void ctx.close(), CHIME_CLOSE_DELAY_MS);
  } catch {
    // No audio: the visual notice and the notification remain.
  }
}
