import { lazy, Suspense, useEffect, useState, type SyntheticEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import { loginRequest, resendVerificationRequest } from '../api/authService';
import TwoFactorCodeForm from '../components/Auth/TwoFactorCodeForm';
import { useI18n } from '../i18n/useI18n';
import { isSafeRedirectPath } from '../lib/safeRedirect';
import { getHttpStatus } from '../lib/httpError';
import PageLayout from '../components/Layout/PageLayout';
import Button from '../components/UI/Button';
import Input from '../components/UI/Input';
import FormError from '../components/UI/FormError';
import AuthCard from '../components/Auth/AuthCard';
import OAuthProviderList from '../components/Auth/OAuthProviderList';
import AuthSwitchLink from '../components/Auth/AuthSwitchLink';
import useSeo from '../hooks/useSeo';

// Lazy: only appears when login returns a blocked account.
const AccountBlockedPage = lazy(() => import('../components/AccountBlocked/AccountBlockedPage'));

interface BlockedLoginInfo {
  message: string;
  appealToken: string;
}

export default function Login() {
  const { t } = useI18n();
  useSeo({
    title: t('auth.seo.login'),
    description: t('ui.logInToProductivityMaxing'),
    path: '/login',
  });
  const navigate = useNavigate();
  const { login, isAuthenticated, isAuthLoading } = useAuth();
  const [searchParams] = useSearchParams();
  // e.g. Login reached from SharedNotebookEntry.tsx's "Log in" button on
  // an AUTHORIZED share, so the person lands back where they started
  // instead of the generic dashboard. Only ever trusted after
  // isSafeRedirectPath() below - see that helper for why.
  const redirectParam = searchParams.get('redirect');
  const safeRedirect = redirectParam && isSafeRedirectPath(redirectParam) ? redirectParam : null;

  const [email, setEmail] = useState('');

  // Session already valid (e.g. suspended tab that came back to /login): does not show the
  // form, goes on to the destination.
  useEffect(() => {
    if (isAuthLoading || !isAuthenticated) return;
    navigate(safeRedirect ?? '/dashboard', { replace: true });
  }, [isAuthLoading, isAuthenticated, safeRedirect, navigate]);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  // Distinct from `error`: SUSPENDED/BANNED is not "wrong credentials",
  // it replaces the whole form with the same block screen used in the middle
  // of a session (see AccountBlockedGate.tsx). Only here there is no
  // cookie yet (the login really failed), so we pass the
  // short-lived appealToken returned in the error itself (see
  // AuthService.accountBlockedResponse in the backend).
  const [blockedInfo, setBlockedInfo] = useState<BlockedLoginInfo | null>(null);
  // Right password but email not yet verified (only with verification enabled in the
  // backend): shows a warning + resend button instead of "invalid credentials".
  const [needsVerification, setNeedsVerification] = useState(false);
  // Account with 2FA (only with TWO_FACTOR_ENABLED in the backend): challenge token.
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState('');

  const handleResend = async () => {
    setResendMessage('');
    try {
      await resendVerificationRequest(email);
      setResendMessage(t('auth.resendOk'));
    } catch {
      setResendMessage(t('auth.resendFailed'));
    }
  };

  const handleLogin = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault(); // Stops the browser from reloading the page on Enter!
    setError('');
    setNeedsVerification(false);
    setResendMessage('');

    try {
      const result = await loginRequest(email, password);
      if (result.requiresTwoFactor) {
        setTwoFactorToken(result.twoFactorToken);
        return;
      }
      const { csrfToken } = result;

      // Uses the hook to keep the csrf token in memory and notify the app
      login(csrfToken);
      const destination =
        redirectParam && isSafeRedirectPath(redirectParam) ? redirectParam : '/dashboard';
      navigate(destination, { replace: true });
    } catch (err) {
      const data = (err as { response?: { data?: Record<string, unknown> } })?.response?.data;
      if (data?.code === 'ACCOUNT_BLOCKED' && typeof data.appealToken === 'string') {
        setBlockedInfo({
          message: typeof data.message === 'string' ? data.message : t('auth.blockedDefault'),
          appealToken: data.appealToken,
        });
        return;
      }
      if (data?.code === 'EMAIL_NOT_VERIFIED') {
        setNeedsVerification(true);
        return;
      }
      // E-16: 429 and server/network down no longer look like a wrong password.
      const status = getHttpStatus(err);
      if (status === 429) {
        setError(t('auth.tooManyAttempts'));
      } else if (status === undefined || status >= 500) {
        setError(t('auth.serverUnavailable'));
      } else {
        setError(t('auth.invalidCredentials'));
      }
    }
  };

  if (blockedInfo) {
    return (
      <Suspense fallback={null}>
        <AccountBlockedPage
          bearerToken={blockedInfo.appealToken}
          initialMessage={blockedInfo.message}
        />
      </Suspense>
    );
  }

  if (twoFactorToken) {
    return (
      <PageLayout>
        <AuthCard title={t('auth.twoFactorTitle')}>
          <TwoFactorCodeForm
            token={twoFactorToken}
            onSuccess={(csrfToken) => {
              login(csrfToken);
              const destination =
                redirectParam && isSafeRedirectPath(redirectParam) ? redirectParam : '/dashboard';
              navigate(destination, { replace: true });
            }}
          />
        </AuthCard>
      </PageLayout>
    );
  }

  return (
    <PageLayout>
      <AuthCard title={t('auth.loginTitle')}>
        <form onSubmit={handleLogin} className="space-y-4">
          {error && <FormError message={error} />}
          {needsVerification && (
            <div className="rounded-lg border border-amber-800/50 bg-amber-900/10 p-3 text-sm text-amber-300">
              {t('auth.verifyPrompt')}
              <button
                type="button"
                onClick={handleResend}
                className="block mt-2 underline text-violet-400 hover:text-violet-300"
              >
                {t('auth.resendConfirmation')}
              </button>
              {resendMessage && <span className="block mt-1 text-xs text-neutral-400">{resendMessage}</span>}
            </div>
          )}

          <Input
            label={t('auth.emailOrHandle')}
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Input
            label={t('auth.password')}
            type="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="text-right -mt-2">
            <Link to="/forgot-password" className="text-sm text-violet-400 hover:text-violet-300">
              {t('auth.forgotLink')}
            </Link>
          </div>

          <Button type="submit" className="w-full">
            {t('auth.login')}
          </Button>
        </form>

        <AuthSwitchLink
          question={t('auth.noAccount')}
          linkText={t('auth.signUp')}
          to={safeRedirect ? `/register?redirect=${encodeURIComponent(safeRedirect)}` : '/register'}
        />

        <OAuthProviderList message={t('auth.oauthLogin')} returnTo={safeRedirect} />
      </AuthCard>
    </PageLayout>
  );
}
