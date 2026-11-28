/**
 * SCR-002: can a Supabase Auth password credential open this local account? It is
 * the inverse of SCR-001 (oauth-merge.policy.ts): there a password account
 * receives an OAuth login; here an account that already exists (often
 * OAuth-only) receives a password login.
 *
 * Supabase Auth accepts signups from anyone (including directly with the public
 * anon key of the frontend) and password login does not prove that whoever
 * created it owns the email. Therefore:
 * - account with supabaseAuthId: only the credential linked to it opens the
 *   account;
 * - account without supabaseAuthId but with OAuth logins: it never had a
 *   password in this app. The owner adds one in Profile
 *   (PATCH /auth/me/password, with a valid session), which links the right
 *   credential;
 * - account without supabaseAuthId and without OAuth: old password account, from
 *   before the supabaseAuthId field. It keeps signing in and the field is
 *   filled.
 */
export function canPasswordCredentialOpenAccount(
  account: { supabaseAuthId: string | null },
  incomingSupabaseAuthId: string,
  oauthIdentityCount: number,
): boolean {
  if (account.supabaseAuthId) {
    return account.supabaseAuthId === incomingSupabaseAuthId;
  }
  return oauthIdentityCount === 0;
}
