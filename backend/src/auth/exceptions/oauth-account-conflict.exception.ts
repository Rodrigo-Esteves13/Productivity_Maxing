import { ConflictException } from '@nestjs/common';

/**
 * Thrown in resolveIdentity() when an OAuth login (Google/GitHub/Discord) finds
 * an email that already belongs to another User, but we cannot safely auto-merge
 * (the provider does not confirm that the email is theirs).
 *
 * It is its own class, and not a generic ConflictException, so that
 * OAuthConflictRedirectFilter can catch it specifically on the OAuth callback
 * routes and redirect to the frontend with a friendly message - instead of
 * returning the raw exception JSON directly in the browser (which is what
 * happens on a normal GET navigation to a callback route, since it is not a
 * fetch/XHR request from the frontend).
 */
export class OAuthAccountConflictException extends ConflictException {
  constructor(public readonly conflictEmail: string) {
    super(
      `An account with the email ${conflictEmail} already exists. Sign in with your original method, then link this provider from your profile settings.`,
    );
  }
}
