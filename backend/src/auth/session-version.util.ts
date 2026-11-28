/**
 * Is the token still valid? Only if the version it carries is the current
 * version of the user. Tokens issued before `tv` existed do not carry it and
 * count as version 0 (everyone's initial version), so the change did not log
 * anyone out; the first logout or password change is what invalidates them.
 */
export function isSessionCurrent(
  tokenVersionInJwt: number | undefined,
  currentVersion: number,
): boolean {
  return (tokenVersionInJwt ?? 0) === currentVersion;
}
