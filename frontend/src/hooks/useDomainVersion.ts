import { useSyncExternalStore } from 'react';
import { getDomainsVersion, subscribeToDomainChanges, type DataDomain } from '../lib/domainEvents';

// Combined version of the requested domains (see lib/domainEvents.ts).
// Changes whenever another part of the app writes to one of them.
export function useDomainVersion(domains: readonly DataDomain[]): number {
  return useSyncExternalStore(subscribeToDomainChanges, () => getDomainsVersion(domains));
}

// Key ready for `refreshKey`: joins the domain version to a key the hook
// already had (e.g. the id of the last ended session). Changes when either
// of the two changes, so the fetch is redone silently.
export function useDomainKey(domains: readonly DataDomain[], baseKey?: string | number | null): string {
  const version = useDomainVersion(domains);
  return `${baseKey ?? ''}#${version}`;
}
