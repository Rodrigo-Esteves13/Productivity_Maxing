import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import { fetchCsrfToken } from '../../api/authService';
import { takePostAuthRedirect } from '../../lib/postAuthRedirect';
import { refreshCalendarStatus } from '../../hooks/useCalendarStatus';
import { useI18n } from '../../i18n/useI18n';
import { fillNodes } from '../../i18n/fillNodes';

const AccountBlockedPage = lazy(() => import('../AccountBlocked/AccountBlockedPage'));

// Sensitive values that OAuthConflictRedirectFilter puts in the fragment
// (#appeal=... on a banned/suspended account, #email=... on an account conflict).
// Read once and removed from the address bar, so they do not stay in history.
function takeFromHash(key: string): string | null {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const value = params.get(key);
  if (value) {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  return value;
}

export default function AuthCallback() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login } = useAuth();
  // Avoids firing the request twice in StrictMode (dev) / re-renders.
  const hasRun = useRef(false);
  const [conflictEmail, setConflictEmail] = useState<string | null>(null);
  const [appealToken, setAppealToken] = useState<string | null>(null);
  const [genericError, setGenericError] = useState<{ stillAuthenticated: boolean } | null>(
    null,
  );

  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;

    // OAuthConflictRedirectFilter in the backend redirects here with
    // ?error=account_conflict#email=... when the same email already has an account
    // by another method: we show a clear message instead of trying to
    // continue the login (which would fail anyway, without a session).
    const error = searchParams.get('error');
    if (error === 'account_conflict') {
      setConflictEmail(takeFromHash('email'));
      return;
    }
    // Banned/suspended account: same block screen + appeal as the password
    // login (Login.tsx). Without a token falls into the generic error below.
    if (error === 'account_blocked') {
      const token = takeFromHash('appeal');
      if (token) {
        setAppealToken(token);
      } else {
        setGenericError({ stillAuthenticated: false });
      }
      return;
    }

    (async () => {
      // ?error=oauth_failed: any other OAuth flow error (e.g. failure
      // connecting Google Calendar). If the request came from a "link" flow
      // (login/link-calendar require a prior session via JwtAuthGuard), the
      // original session cookie was never touched, so we
      // always try to fetch a csrf token to know if there is still a valid
      // session, instead of assuming logout.
      if (error === 'oauth_failed') {
        try {
          const csrfToken = await fetchCsrfToken();
          login(csrfToken);
          setGenericError({ stillAuthenticated: true });
        } catch {
          setGenericError({ stillAuthenticated: false });
        }
        return;
      }

      try {
        // The backend already set the HttpOnly session cookie before this
        // redirect: all that is left is to fetch a csrf token so the rest of the app
        // can make state-changing requests.
        const csrfToken = await fetchCsrfToken();
        login(csrfToken);
        // Invalidates the useCalendarStatus cache: covers both the normal login
        // (nothing changes) and the return from the /auth/google/link-calendar flow
        // (here the real state did change from "not connected" to "connected").
        refreshCalendarStatus();
        navigate(takePostAuthRedirect() ?? '/dashboard', { replace: true });
      } catch {
        navigate('/login', { replace: true });
      }
    })();
  }, [navigate, login, searchParams]);

  if (appealToken) {
    return (
      <Suspense fallback={null}>
        <AccountBlockedPage bearerToken={appealToken} />
      </Suspense>
    );
  }

  if (genericError) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-neutral-950 px-4">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-neutral-100 mb-3">
            {t('common.error.title')}
          </h1>
          <p className="text-neutral-400 mb-6">
            {t('auth.callback.errorBody')}
          </p>
          <Link
            to={genericError.stillAuthenticated ? '/profile' : '/login'}
            className="inline-block rounded-md bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium px-4 py-2 transition-colors"
          >
            {genericError.stillAuthenticated ? t('auth.callback.backToProfile') : t('auth.backToLogin')}
          </Link>
        </div>
      </div>
    );
  }

  if (conflictEmail) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-neutral-950 px-4">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-neutral-100 mb-3">
            {t('auth.callback.conflictTitle')}
          </h1>
          <p className="text-neutral-400 mb-6">
            {fillNodes(t('auth.callback.conflictBody'), { email: <strong>{conflictEmail}</strong> })}
          </p>
          <Link
            to="/login"
            className="inline-block rounded-md bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium px-4 py-2 transition-colors"
          >
            {t('auth.backToLogin')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-neutral-950">
      <p className="text-neutral-400 animate-pulse">{t('auth.callback.authenticating')}</p>
    </div>
  );
}