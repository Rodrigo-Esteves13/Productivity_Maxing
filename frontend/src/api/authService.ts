// src/api/authService.ts
import api, { refreshSession } from './client';
import type { SecurityActivityExport } from '../utils/securityActivityCsv';
import type { DeviceSession } from '../types/models';

// AUTH ENDPOINTS
// Login/register no longer return the JWT in the body: the backend sets it in an
// HttpOnly cookie directly. What comes back here is only the csrfToken, which
// AuthContext keeps in memory (see api/csrfStore.ts) to resend it in the
// X-CSRF-Token header of the following requests.
export type LoginResult =
  | { csrfToken: string; requiresTwoFactor?: undefined }
  | { requiresTwoFactor: true; twoFactorToken: string; csrfToken?: undefined };

export const loginRequest = async (
  email: string,
  password: string,
): Promise<LoginResult> => {
  const response = await api.post<LoginResult>('/auth/login', {
    email,
    password,
  });
  return response.data;
};

// 2FA (only exists with TWO_FACTOR_ENABLED in the backend).
export const twoFactorLoginRequest = async (
  token: string,
  code: string,
): Promise<{ csrfToken: string }> => {
  const response = await api.post<{ csrfToken: string }>('/auth/2fa/login', { token, code });
  return response.data;
};

export const beginTwoFactorSetup = async (): Promise<{ secret: string; otpauthUri: string }> => {
  const response = await api.post<{ secret: string; otpauthUri: string }>('/auth/2fa/setup');
  return response.data;
};

export const confirmTwoFactorSetup = async (code: string): Promise<{ recoveryCodes: string[] }> => {
  const response = await api.post<{ recoveryCodes: string[] }>('/auth/2fa/confirm', { code });
  return response.data;
};

export const disableTwoFactor = async (code: string): Promise<void> => {
  await api.post('/auth/2fa/disable', { code });
};

export const registerRequest = async (data: {
  name?: string;
  email: string;
  password: string;
}): Promise<RegisterResult> => {
  const response = await api.post<RegisterResult>('/auth/register', data);
  return response.data;
};

// With email verification ON in the backend (REQUIRE_EMAIL_VERIFICATION)
// registration does not open a session: it returns this shape instead of a csrfToken.
// Email of an account that does not have a password yet (Google/GitHub/Discord): the
// backend sends a link for the owner to join the same account, without a session.
export type RegisterResult =
  | { csrfToken: string; requiresEmailVerification?: undefined; passwordLinkSent?: undefined }
  | { requiresEmailVerification: true; email: string; csrfToken?: undefined; passwordLinkSent?: undefined }
  | { passwordLinkSent: true; email: string; csrfToken?: undefined; requiresEmailVerification?: undefined };

// /set-password page: sets the password of the account from the email link. Does not
// open a session, the login afterwards is the normal one.
export const completePasswordLinkRequest = async (token: string, password: string): Promise<{ email: string }> => {
  const response = await api.post<{ linked: true; email: string }>('/auth/password-link', { token, password });
  return { email: response.data.email };
};

// Verification email link (/verify-email page).
export const verifyEmailRequest = async (token: string): Promise<{ email: string }> => {
  const response = await api.post<{ verified: true; email: string }>('/auth/verify-email', { token });
  return { email: response.data.email };
};

// Always a generic response (never says whether the email has an account).
export const resendVerificationRequest = async (email: string): Promise<void> => {
  await api.post('/auth/resend-verification', { email });
};

export const logoutRequest = async (): Promise<void> => {
  await api.post('/auth/logout');
};

// Asks the backend to trigger the password recovery email
// (Supabase). The response is always the same generic message, whether the email
// exists or not: there is no way to tell from this if the account exists.
export const forgotPasswordRequest = async (email: string): Promise<void> => {
  await api.post('/auth/forgot-password', { email });
};

// End of "I forgot my password": the backend validates the token of the Supabase
// recovery session, changes the password and ends all sessions of the account.
export const RESET_LINK_INVALID_CODE = 'RESET_LINK_INVALID';
export const completePasswordResetRequest = async (accessToken: string, password: string): Promise<void> => {
  await api.post('/auth/reset-password', { accessToken, password });
};

// Sets or changes the password of the authenticated account (works both for
// OAuth-only accounts adding their first password and for accounts that already
// had one). If the account already has a password, the current one is mandatory (the backend
// returns 400 without it and 401 if it is wrong).
export const setPasswordRequest = async (password: string, currentPassword?: string): Promise<void> => {
  await api.patch('/auth/me/password', currentPassword ? { password, currentPassword } : { password });
};

// Called after an OAuth redirect (the session cookie is already there,
// but the csrfToken did not come in the redirect) and also at app startup, to
// check whether a valid session still exists and get a new csrf token.
// With the access JWT (15 min) already expired, the backend responds
// refreshable: true and the session is renewed here with the refresh token, without
// asking to log in again.
export const fetchCsrfToken = async (): Promise<string> => {
  const response = await api.get<{ authenticated: boolean; csrfToken?: string; refreshable?: boolean }>(
    '/auth/csrf',
  );
  if (response.data.authenticated && response.data.csrfToken) {
    return response.data.csrfToken;
  }
  if (response.data.refreshable) {
    const refreshed = await refreshSession();
    if (refreshed) return refreshed.csrfToken;
  }
  throw new Error('Not authenticated');
};

// Ensures a session with a valid access JWT before leaving the app for a
// backend flow by navigation (e.g. connecting Google Calendar), where the
// HTTP client cannot renew the token on its own. ALWAYS renews (new JWT
// with the full 15 minutes): the Google callback only accepts "link account"
// with the JWT still valid, and a token about to expire (e.g. 30 s) died
// during the consent screen. Without a refresh token (old session), falls back
// to a cheap authenticated request, as before.
export const ensureFreshSession = async (): Promise<void> => {
  if (await refreshSession()) return;
  await api.get('/auth/me');
};

// PER-DEVICE SESSIONS (Devices page)
export const getDeviceSessions = async (): Promise<DeviceSession[]> => {
  const response = await api.get<DeviceSession[]>('/auth/sessions');
  return response.data;
};

export const revokeDeviceSession = async (id: string): Promise<void> => {
  await api.delete(`/auth/sessions/${encodeURIComponent(id)}`);
};

export const revokeOtherDeviceSessions = async (): Promise<void> => {
  await api.post('/auth/sessions/revoke-others');
};

// "Download my security activity" export (Devices page): only the own
// account, without hashes or tokens. The CSV is built in utils/securityActivityCsv.
export const getSecurityActivityExport = async (): Promise<SecurityActivityExport> => {
  const response = await api.get<SecurityActivityExport>('/auth/security-activity/export');
  return response.data;
};
