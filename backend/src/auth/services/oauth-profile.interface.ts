import type { Provider } from '@prisma/client';

export interface OAuthProfileData {
  provider: Provider;
  providerAccountId: string;
  email: string;
  name?: string;
  accessToken?: string;
  refreshToken?: string;
  // Whether the provider confirms that the email really belongs to the person (Google
  // and GitHub expose this; Discord does not have this field, so the Discord strategy
  // must never pass `true` here). Only verified emails can auto-merge with an existing
  // local account.
  emailVerified: boolean;
  // Space-separated scope returned by Google in the token exchange. Undefined for
  // providers that do not expose it (GitHub/Discord never pass it) - used by
  // CalendarService to know whether this Identity already has Google Calendar access,
  // without having to call Google.
  scope?: string;
  // URL of the profile photo returned by the provider (Google/GitHub/Discord). Only
  // used to fill avatarUrl automatically - never overwrites an avatar that the user
  // has already uploaded manually (see resolveIdentity()).
  photo?: string;
}
