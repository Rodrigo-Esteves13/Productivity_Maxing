import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { COOKIE_NOTICE_DISMISSED_KEY } from '../../lib/constants';
import { useI18n } from '../../i18n/useI18n';

// Desktop already has the Register/Log in buttons sitting right under the
// hero, always in view on any reasonable viewport height. On mobile the
// hero + both buttons scroll away as soon as someone reads the feature
// cards or the FAQ below - this keeps a persistent, thumb-reachable way
// back to sign-up without needing to scroll back up. sm:hidden means it
// never shows on desktop, where it'd just be redundant.
//
// Gated on the cookie notice's dismissed state: CookieNotice.tsx is also
// `fixed bottom-0 inset-x-0` - showing both at once would have them
// overlap at the exact same screen position, with CookieNotice's higher
// z-index just covering this up entirely. Simplest correct fix: wait
// until the (one-time, one-tap) cookie notice is dismissed before this
// appears, rather than guessing at a pixel offset that only holds for one
// specific line-wrap of the cookie notice's text.
export default function StickyMobileCta() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [cookieNoticeDismissed, setCookieNoticeDismissed] = useState(true);
  // Only appears after the hero buttons leave the screen: with them visible
  // there were two identical "Get started" buttons one on top of the other.
  const [heroCtaVisible, setHeroCtaVisible] = useState(true);

  useEffect(() => {
    try {
      setCookieNoticeDismissed(!!window.localStorage.getItem(COOKIE_NOTICE_DISMISSED_KEY));
    } catch {
      setCookieNoticeDismissed(true);
    }
  }, []);

  useEffect(() => {
    const hero = document.getElementById('hero-cta');
    if (!hero || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) => setHeroCtaVisible(entry.isIntersecting));
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  if (!cookieNoticeDismissed || heroCtaVisible) return null;

  return (
    <div className="print-hide sm:hidden fixed bottom-0 inset-x-0 z-40 border-t border-neutral-800 bg-neutral-950/95 backdrop-blur px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <button
        type="button"
        onClick={() => navigate('/register')}
        className="w-full py-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold transition-colors"
      >
        {t('ui.getStartedForFree')}
      </button>
    </div>
  );
}
