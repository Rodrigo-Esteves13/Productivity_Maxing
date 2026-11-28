import type { User } from '@prisma/client';

// Injected dependencies so that the logic can be tested without Supabase or DB.
export interface MergeHardeningDeps {
  // Changes the password in Supabase Auth. Returns the error (or null on success).
  replacePassword: (
    supabaseAuthId: string,
    newPassword: string,
  ) => Promise<{ message: string; status?: number; code?: string } | null>;
  // Bumps the version of the user sessions and returns the updated user.
  revokeSessions: (userId: string) => Promise<User>;
  generatePassword: () => string;
}

export class MergeHardeningError extends Error {}

function isCredentialMissing(error: {
  status?: number;
  code?: string;
}): boolean {
  return error.status === 404 || error.code === 'user_not_found';
}

/**
 * SCR-001: an OAuth login with a verified email has just been merged into an
 * already existing local account. If that account was created with a password
 * and never had any OAuth login, whoever created it may not own the email
 * (signup does not require confirmation): the email verified by the provider
 * proves who the owner is, so the old password and the sessions opened with it
 * stop being valid. The owner sets a new one via "forgot password".
 *
 * Accounts that already had some OAuth login stay as they are: it is not a first
 * merge and the owner had already proven the email.
 */
export async function neutralizePreexistingCredential(
  deps: MergeHardeningDeps,
  user: User,
  existingIdentityCount: number,
): Promise<User> {
  if (!user.supabaseAuthId || existingIdentityCount > 0) return user;

  const error = await deps.replacePassword(
    user.supabaseAuthId,
    deps.generatePassword(),
  );
  if (error) {
    // Supabase does not know this credential: there is no password to invalidate.
    if (isCredentialMissing(error)) return user;
    // Fails closed: if we cannot invalidate the password, we do not let the login
    // proceed with the account still accessible to whoever registered it.
    throw new MergeHardeningError(
      `Could not secure the account: ${error.message}`,
    );
  }
  return deps.revokeSessions(user.id);
}
