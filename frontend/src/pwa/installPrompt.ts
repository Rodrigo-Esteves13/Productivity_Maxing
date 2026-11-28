// PWA installation ("Add to home screen").
//
// Chrome/Edge/Android fire `beforeinstallprompt` once, often
// before any component mounts. So the event is caught here, at
// startup (initInstallPrompt in main.tsx), and kept until someone clicks
// "Install". Safari (iPhone/iPad) does not have this event: there one can only
// explain the steps of the Share button.

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface InstallPromptState {
  // A browser install prompt is stored (Chrome/Edge/Android).
  canPrompt: boolean;
  // A app foi instalada nesta sessao (evento appinstalled).
  installed: boolean;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let state: InstallPromptState = { canPrompt: false, installed: false };
const listeners = new Set<() => void>();

function setState(next: InstallPromptState) {
  state = next;
  for (const listener of listeners) listener();
}

export function initInstallPrompt(): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (event) => {
    // Without this Chrome shows its own mini bar; we want our card.
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    setState({ ...state, canPrompt: true });
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    setState({ canPrompt: false, installed: true });
  });
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getInstallPromptState(): InstallPromptState {
  return state;
}

/** Opens the browser install dialog. true if the person accepted. */
export async function promptInstall(): Promise<boolean> {
  const event = deferredPrompt;
  if (!event) return false;
  // The same event can only be used once.
  deferredPrompt = null;
  setState({ ...state, canPrompt: false });
  await event.prompt();
  const choice = await event.userChoice;
  return choice.outcome === 'accepted';
}

/** The app is already running installed (own window, no browser bar). */
export function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

const IOS_DEVICE = /iphone|ipad|ipod/i;
const IPADOS_PLATFORM = 'MacIntel';

/** iPhone/iPad (iPadOS presents itself as a Mac, but with a touch screen). */
export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return IOS_DEVICE.test(navigator.userAgent) || (navigator.platform === IPADOS_PLATFORM && navigator.maxTouchPoints > 1);
}
