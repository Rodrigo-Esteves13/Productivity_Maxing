import { useState, type SyntheticEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { isSafeRedirectPath } from '../lib/safeRedirect';
import { useAuth } from '../context/useAuth';
import { registerRequest, resendVerificationRequest } from '../api/authService';
import { useI18n } from '../i18n/useI18n';
import PageLayout from '../components/Layout/PageLayout';
import Button from '../components/UI/Button';
import Input from '../components/UI/Input';
import FormError from '../components/UI/FormError';
import AuthCard from '../components/Auth/AuthCard';
import OAuthProviderList from '../components/Auth/OAuthProviderList';
import AuthSwitchLink from '../components/Auth/AuthSwitchLink';
import useSeo from '../hooks/useSeo';
import { fillNodes } from '../i18n/fillNodes';
import { getHttpStatus, HTTP_CONFLICT } from '../lib/httpError';

// Same minimum as the backend (auth-limits.ts PASSWORD_MIN_LENGTH).
const PASSWORD_MIN_LENGTH = 8;
const HTTP_TOO_MANY_REQUESTS = 429;
// Message by HTTP code (E-16); the rest falls back to the generic one.
const REGISTER_ERROR_KEYS: Record<number, string> = {
  [HTTP_CONFLICT]: 'auth.accountExists',
  [HTTP_TOO_MANY_REQUESTS]: 'auth.tooManyAttempts',
};

export default function Register() {
  const { t } = useI18n();
  useSeo({
    title: t('auth.seo.register'),
    description: t('ui.createAFreeProductivityMaxing'),
    path: '/register',
  });
  const navigate = useNavigate();
  const { login } = useAuth();
  // Comes from Login when there was a ?redirect= (e.g. invite link to a
  // class group): registration must also take the person back there.
  const [searchParams] = useSearchParams();
  const redirectParam = searchParams.get('redirect');
  const safeRedirect = redirectParam && isSafeRedirectPath(redirectParam) ? redirectParam : null;
  const loginPath = safeRedirect ? `/login?redirect=${encodeURIComponent(safeRedirect)}` : '/login';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Filled when the backend requires email verification: there is no session,
  // only "go to your email". With the flag off it never happens.
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState('');
  // The email already has an account without a password: the link to add one was sent to
  // that mailbox (see PasswordLinkService in the backend).
  const [linkSentEmail, setLinkSentEmail] = useState<string | null>(null);

  const handleRegister = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError(t('auth.passwordsMismatch'));
      return;
    }
    // Same minimum as the backend (RegisterDto), said before sending (E-16).
    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(t('auth.reset.tooShort'));
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await registerRequest({ name, email, password });
      if (result.requiresEmailVerification) {
        setPendingVerificationEmail(result.email);
        return;
      }
      if (result.passwordLinkSent) {
        setLinkSentEmail(result.email);
        return;
      }
      const { csrfToken } = result;

      // Same behaviour as Login: stores the csrf token and goes straight into the account
      login(csrfToken);
      navigate(safeRedirect ?? '/dashboard', { replace: true });
    } catch (err) {
      const status = getHttpStatus(err);
      setError(t(REGISTER_ERROR_KEYS[status ?? 0] ?? 'auth.registerFailed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!pendingVerificationEmail) return;
    setResendMessage('');
    try {
      await resendVerificationRequest(pendingVerificationEmail);
      setResendMessage(t('auth.resendOkPending'));
    } catch {
      setResendMessage(t('auth.resendFailed'));
    }
  };

  if (linkSentEmail) {
    return (
      <PageLayout>
        <AuthCard title={t('auth.checkEmail')}>
          <p className="text-sm text-neutral-300">
            {fillNodes(t('auth.linkSent'), {
              email: <strong>{linkSentEmail}</strong>,
            })}
          </p>
          <AuthSwitchLink question={t('auth.alreadyHaveAccount')} linkText={t('auth.login')} to={loginPath} />
        </AuthCard>
      </PageLayout>
    );
  }

  if (pendingVerificationEmail) {
    return (
      <PageLayout>
        <AuthCard title={t('auth.checkEmail')}>
          <p className="text-sm text-neutral-300">
            {fillNodes(t('auth.confirmationSent'), {
              email: <strong>{pendingVerificationEmail}</strong>,
            })}
          </p>
          <Button type="button" className="w-full mt-4" onClick={handleResend}>
            {t('auth.resendEmail')}
          </Button>
          {resendMessage && <p className="mt-3 text-xs text-neutral-400">{resendMessage}</p>}
          <AuthSwitchLink question={t('auth.alreadyConfirmed')} linkText={t('auth.login')} to={loginPath} />
        </AuthCard>
      </PageLayout>
    );
  }

  return (
    <PageLayout>
      <AuthCard title={t('auth.registerTitle')}>
        <form onSubmit={handleRegister} className="space-y-4">
          {error && <FormError message={error} />}

          <Input
            label={t('auth.name')}
            type="text"
            placeholder={t('auth.namePlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label={t('auth.email')}
            type="email"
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
          <Input
            label={t('auth.confirmPassword')}
            type="password"
            placeholder="••••••••"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? t('auth.creating') : t('auth.createAccount')}
          </Button>
        </form>

        <AuthSwitchLink question={t('auth.alreadyHaveAccount')} linkText={t('auth.login')} to={loginPath} />

        <OAuthProviderList message={t('auth.oauthRegister')} returnTo={safeRedirect} />
      </AuthCard>
    </PageLayout>
  );
}
