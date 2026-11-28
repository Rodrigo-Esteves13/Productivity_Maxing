// Profile photos coming from the OAuth providers (Google/GitHub/Discord).
//
// Two security/consistency rules, without needing a new column:
//  1. Only https URLs from known hosts of each provider are stored - a `photo`
//     coming from the provider never becomes an arbitrary URL in the client <img>.
//  2. Syncing the photo on login only replaces a photo that ALREADY came from the
//     same provider (host of the same provider). A photo uploaded by the user
//     (own bucket) or coming from another provider is never overwritten.

export type ProviderAvatarOrigin = 'google' | 'github' | 'discord';

const HOST_MATCHERS: Record<ProviderAvatarOrigin, (host: string) => boolean> = {
  google: (host) =>
    host === 'googleusercontent.com' || host.endsWith('.googleusercontent.com'),
  github: (host) => host === 'avatars.githubusercontent.com',
  discord: (host) => host === 'cdn.discordapp.com',
};

// null = not a photo from a known provider (e.g. our bucket, or an invalid/http
// URL).
export function providerAvatarOrigin(
  url: string | null | undefined,
): ProviderAvatarOrigin | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.toLowerCase();
  for (const origin of Object.keys(HOST_MATCHERS) as ProviderAvatarOrigin[]) {
    if (HOST_MATCHERS[origin](host)) return origin;
  }
  return null;
}

// The provider photo is only accepted if it is from a known host.
export function trustedProviderAvatar(
  url: string | null | undefined,
): string | null {
  return providerAvatarOrigin(url) ? (url ?? null) : null;
}

// Decides whether login should save `incoming` as the user avatar:
// - no current avatar: yes (if the new photo is trusted);
// - current avatar from the SAME provider and different: yes (the person changed
//   the photo on Google/GitHub/Discord, we follow);
// - avatar uploaded by the user or from another provider: never.
export function shouldSyncProviderAvatar(
  current: string | null | undefined,
  incoming: string | null | undefined,
): boolean {
  const incomingOrigin = providerAvatarOrigin(incoming);
  if (!incomingOrigin) return false;
  if (!current) return true;
  if (current === incoming) return false;
  return providerAvatarOrigin(current) === incomingOrigin;
}
