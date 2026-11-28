// Version per data domain, so cards that fetch on their own know that
// another part of the app changed that data (the Wellbeing bug:
// deleting a session or completing a task left ring, streak and forecasts
// stale until F5). Whoever writes calls notifyDomainChanged after the write
// succeeds (the services in api/ already do it); whoever reads uses
// useDomainKey (hooks/useDomainVersion.ts) as the refreshKey of its fetch.
//
// Several writes in a row (e.g. completing 20 tasks one by one) merge into a
// single notice after DOMAIN_CHANGE_SETTLE_MS, so the cards do not request
// the data 20 times. In memory state only: each tab has its own.

export type DataDomain = 'tasks' | 'studySessions' | 'grades' | 'areaTeachers' | 'ratings';

export const DATA_DOMAINS: readonly DataDomain[] = ['tasks', 'studySessions', 'grades', 'areaTeachers', 'ratings'];

// Window to merge consecutive writes into a single notice.
export const DOMAIN_CHANGE_SETTLE_MS = 250;

type Listener = () => void;

const published: Record<DataDomain, number> = { tasks: 0, studySessions: 0, grades: 0, areaTeachers: 0, ratings: 0 };
const pending = new Set<DataDomain>();
const listeners = new Set<Listener>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function flush(): void {
  flushTimer = null;
  if (pending.size === 0) return;
  for (const domain of pending) published[domain] += 1;
  pending.clear();
  for (const listener of [...listeners]) listener();
}

// Marks the domains as changed. The notice goes out once, at the end of the window.
export function notifyDomainChanged(...domains: DataDomain[]): void {
  if (domains.length === 0) return;
  for (const domain of domains) pending.add(domain);
  if (flushTimer !== null) clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, DOMAIN_CHANGE_SETTLE_MS);
}

// Current version of a domain (goes up 1 per notice).
export function getDomainVersion(domain: DataDomain): number {
  return published[domain];
}

// Sum of the versions of several domains. It only grows, so it serves as a key:
// it changes whenever any of them changes.
export function getDomainsVersion(domains: readonly DataDomain[]): number {
  let total = 0;
  for (const domain of domains) total += published[domain];
  return total;
}

// Called after each notice (any domain). Returns the unsubscribe.
export function subscribeToDomainChanges(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Tests only: back to the initial state.
export function resetDomainEventsForTests(): void {
  if (flushTimer !== null) clearTimeout(flushTimer);
  flushTimer = null;
  pending.clear();
  listeners.clear();
  for (const domain of DATA_DOMAINS) published[domain] = 0;
}

// Combinations used by several cards (constants: the hook does not recreate arrays).
export const TASK_DOMAINS: readonly DataDomain[] = ['tasks'];
export const GRADE_DOMAINS: readonly DataDomain[] = ['tasks', 'grades'];
export const PLAN_DOMAINS: readonly DataDomain[] = ['tasks', 'studySessions'];
export const FORECAST_DOMAINS: readonly DataDomain[] = ['tasks', 'grades', 'studySessions'];
export const RATING_DOMAINS: readonly DataDomain[] = ['ratings'];
export const AREA_OVERVIEW_DOMAINS: readonly DataDomain[] = ['tasks', 'grades', 'areaTeachers'];
