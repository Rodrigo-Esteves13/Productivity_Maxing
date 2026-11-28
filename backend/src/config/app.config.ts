// Frontend URL, used by CORS (main.ts), OAuth redirects
// (auth.controller.ts, auth.service.ts, oauth-conflict-redirect.filter.ts)
// and by the links in emails (mail.service.ts). Centralized here instead of
// each file repeating the same 'http://localhost:5173' fallback, which only
// serves local development without FRONTEND_URL set; in production
// (Render) the env var is always set, this value is never really used
// there.
const DEFAULT_LOCAL_FRONTEND_URL = 'http://localhost:5173';

// Values accepted as "on" in an environment flag (anything else, or a
// missing variable, is off).
const ENV_FLAG_ON_VALUES = new Set(['true', '1', 'yes', 'on']);

function isEnvFlagOn(name: string): boolean {
  const raw = process.env[name]?.trim().toLowerCase();
  return raw !== undefined && ENV_FLAG_ON_VALUES.has(raw);
}

export function getFrontendUrl(): string {
  return process.env.FRONTEND_URL ?? DEFAULT_LOCAL_FRONTEND_URL;
}

// Google Maps Distance Matrix API key, used only by
// ScheduleService.estimateCommute() to compute commuteMinutes
// automatically from homeAddress/campusAddress. Unlike the "mandatory"
// secrets (JWT secret, etc.) this one NEVER makes the app fail
// to start if missing: it is an optional feature that always falls back
// to the manual commuteMinutes value when it is not
// configured (see comment in ScheduleService).
export function getGoogleMapsApiKey(): string | null {
  return process.env.GOOGLE_MAPS_API_KEY?.trim() || null;
}

// Mandatory email verification for email+password accounts. OFF by
// default (missing variable = false): with the flag false, registration and
// login behave exactly as before and no verification email is sent
// automatically. Turning on = set REQUIRE_EMAIL_VERIFICATION=true on Render
// (no code deploy). OAuth accounts are never affected (the provider already
// verified the email) and accounts that already existed before the migration are
// verified by default (see User.emailVerifiedAt in schema.prisma).
export function isEmailVerificationRequired(): boolean {
  return isEnvFlagOn('REQUIRE_EMAIL_VERIFICATION');
}

// 2FA via authenticator app (TOTP). OFF by default: with the flag false no
// 2FA endpoint responds (404), nobody can enable it and login does not
// ask anyone for a code. Turning on = TWO_FACTOR_ENABLED=true on Render. Whoever
// enables 2FA with the flag on has to give the code on every login from then on
// (email+password and OAuth).
export function isTwoFactorEnabled(): boolean {
  return isEnvFlagOn('TWO_FACTOR_ENABLED');
}

// Supabase Storage buckets and email sender name. All have a
// default value because they only change if the Supabase project uses other names.
const DEFAULT_AVATAR_BUCKET = 'avatars';
const DEFAULT_NOTEBOOK_BUCKET = 'notebook-photos';
const DEFAULT_NOTEBOOK_ATTACHMENTS_BUCKET = 'notebook-attachments';
const DEFAULT_MAIL_FROM_NAME = 'Productivity Maxing';

export function getAvatarBucket(): string {
  return process.env.SUPABASE_AVATAR_BUCKET ?? DEFAULT_AVATAR_BUCKET;
}

export function getNotebookBucket(): string {
  return process.env.SUPABASE_NOTEBOOK_BUCKET ?? DEFAULT_NOTEBOOK_BUCKET;
}

export function getNotebookAttachmentsBucket(): string {
  return (
    process.env.SUPABASE_NOTEBOOK_ATTACHMENTS_BUCKET ??
    DEFAULT_NOTEBOOK_ATTACHMENTS_BUCKET
  );
}

export function getMailFromName(): string {
  return process.env.SMTP_FROM_NAME ?? DEFAULT_MAIL_FROM_NAME;
}
