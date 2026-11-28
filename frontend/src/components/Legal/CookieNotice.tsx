import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { COOKIE_NOTICE_DISMISSED_KEY } from '../../lib/constants';
import { useI18n } from '../../i18n/useI18n';
import { fillNodes } from '../../i18n/fillNodes';

/**
 * Informative cookie notice. It is NOT a blocker/consent-gate, because
 * the only cookies we use (HttpOnly session + CSRF) are "strictly
 * necessary" under GDPR (art. 5(3) of the ePrivacy Directive), which
 * is exempt from the prior consent requirement. It only needs
 * clear information, which is what this component provides.
 *
 * Stores nothing analytical and connects to no tracking service. It only
 * remembers, via localStorage, that the user has already seen and closed the notice.
 */
export default function CookieNotice() {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const dismissed = window.localStorage.getItem(COOKIE_NOTICE_DISMISSED_KEY);
    if (!dismissed) setVisible(true);
  }, []);

  const dismiss = () => {
    window.localStorage.setItem(COOKIE_NOTICE_DISMISSED_KEY, 'true');
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 z-50 border-t border-neutral-800 bg-neutral-950/95 px-4 py-4 sm:px-6">
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-6">
        <p className="text-sm text-neutral-300 flex-1">
          {fillNodes(t('ui.cookieNoticeText'), {
            link: (
              <Link to="/privacy" className="underline text-violet-400 hover:text-violet-300">
                {t('ui.privacyPolicy')}
              </Link>
            ),
          })}
        </p>
        <button
          onClick={dismiss}
          className="shrink-0 rounded-md bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium px-4 py-2 pointer-coarse:min-h-11 transition-colors"
        >
          {t('ui.gotIt')}
        </button>
      </div>
    </div>
  );
}
