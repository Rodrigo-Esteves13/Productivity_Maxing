/**
 * Name to show in pushes and notifications: User.name is optional (accounts
 * created by email/password may not have one), so it falls back to the local
 * part of the email, as the notebook notifications already did. Never returns
 * only spaces.
 */
export function pushDisplayName(
  user: { name?: string | null; email?: string | null } | null | undefined,
): string {
  const name = user?.name?.trim();
  if (name) return name;
  return user?.email?.split('@')[0]?.trim() ?? '';
}
