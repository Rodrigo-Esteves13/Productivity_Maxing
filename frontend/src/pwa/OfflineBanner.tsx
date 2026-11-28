import { useOnlineStatus } from './useOnlineStatus';
import { useI18n } from '../i18n/useI18n';

/**
 * Fixed warning at the top when the browser is offline.
 *
 * Important: the app does not cache user data (tasks etc. are
 * always NetworkOnly in the service worker), so "offline" here really means
 * "no access to the API". There is no hidden stale data, only the static
 * UI (shell). The SW keeps the last copy of index.html (NetworkFirst
 * navigation rule in vite.config.ts) and the build JS/CSS
 * (precache), so the app opens and reloads offline after at least
 * one visit with network since the last deploy. This banner exists so the user
 * understands why actions are failing.
 *
 * Lives inside the Navbar (which is sticky): being itself sticky top-0
 * next to it, the navbar covered it as soon as you scrolled.
 */
export default function OfflineBanner() {
  const isOnline = useOnlineStatus();
  const { t } = useI18n();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-violet-800 px-4 py-2 text-sm font-medium text-neutral-50"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        width={16}
        height={16}
        className="shrink-0"
      >
        <path d="M1 1l22 22" />
        <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
        <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
        <path d="M10.71 5.05A16 16 0 0 1 22.58 9" />
        <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" />
        <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
        <line x1="12" y1="20" x2="12.01" y2="20" />
      </svg>
      {t('ui.offlineBanner')}
    </div>
  );
}
