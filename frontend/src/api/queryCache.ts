import { CanceledError } from 'axios';
import { forgetInFlightGets } from './dedupeGets';

// GET cache by key, in memory only and for this tab only (F-16, F-47).
//
// - Fresh (age < freshMs): returns the stored copy, no network.
// - Stale (freshMs <= age < staleMs): returns the stored copy and requests
//   again in the background (stale-while-revalidate). The new response is kept for
//   the next request; if it changed, runs onRevalidated (e.g. notify the cards) and
//   delivers it to whoever subscribed to the key (subscribeToRevalidated).
// - Expired or no entry: goes to the network. Identical in-flight requests share one.
//
// Safety rules:
// - Each caller receives its own copy (clone of the query): nobody mutates the stored
//   value.
// - invalidateQueries (writes, see mutationInvalidation.ts) deletes the
//   entries and releases the in-flight requests: a request started before the
//   invalidation delivers the response to whoever was already waiting, but never stores it.
// - While a write is running (trackWrite) no response is
//   stored or delivered to subscribers: it may still be the previous state,
//   even if the request starts and ends in the middle of a slow write.
// - clearQueryCache (logout, 401, user switch) deletes everything, including
//   the "last known", and releases everything in flight.
// - Each caller's signal only cancels its own wait. The network request is only
//   cancelled when ALL waiters have cancelled.
//
// Across tabs: each local invalidation is announced via BroadcastChannel
// (only the word "invalidar"/"limpar", never data). Without BroadcastChannel
// (old browsers) each query's short TTL applies.

export interface QueryOptions<T> {
  // Up to this age the stored copy serves without going to the network.
  freshMs: number;
  // Up to this age the stored copy serves, but it is requested again behind the scenes.
  // Equal to freshMs = no stale-while-revalidate.
  staleMs: number;
  // Copy delivered to each caller (the stored value never leaves).
  clone: (value: T) => T;
  // Also stores the "last known" (see peekLastKnown).
  keepLastKnown?: boolean;
  // Called when a background revalidation brought different data.
  onRevalidated?: () => void;
}

export interface CachedQueryCall {
  signal?: AbortSignal;
  // Ignores the stored copy and any older in-flight request.
  force?: boolean;
}

interface Entry {
  value: unknown;
  fetchedAt: number;
  expiresAt: number;
}

interface Flight {
  promise: Promise<unknown>;
  controller: AbortController;
  waiters: number;
  // Background revalidation: nobody waits, not cancelled by abort.
  background: boolean;
  settled: boolean;
}

interface LastKnown {
  value: unknown;
  fetchedAt: number;
}

const BROADCAST_CHANNEL_NAME = 'pm-query-cache';
type BroadcastMessage = 'invalidate' | 'clear';

const entries = new Map<string, Entry>();
const inFlight = new Map<string, Flight>();
const lastKnown = new Map<string, LastKnown>();
const revalidationListeners = new Map<string, Set<(value: unknown) => void>>();
let owner: string | null = null;
let pendingWrites = 0;
let channel: BroadcastChannel | null | undefined;

function now(): number {
  return Date.now();
}

function getChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = null;
  if (typeof BroadcastChannel === 'undefined') return channel;
  try {
    const created = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    created.onmessage = (event: MessageEvent<BroadcastMessage>) => applyRemote(event.data);
    // In Node (tests) the channel must not keep the process alive.
    (created as unknown as { unref?: () => void }).unref?.();
    channel = created;
  } catch {
    channel = null;
  }
  return channel;
}

function broadcast(message: BroadcastMessage): void {
  try {
    getChannel()?.postMessage(message);
  } catch {
    // Channel closed: the other tabs are left with the TTL.
  }
}

// Message from another tab: only touches this tab, without resending.
function applyRemote(message: BroadcastMessage): void {
  if (message === 'clear') dropEverything();
  else if (message === 'invalidate') {
    forgetInFlightGets();
    dropMatching(() => true, false);
  }
}

function sweep(at: number): void {
  for (const [key, entry] of entries) {
    if (entry.expiresAt <= at) entries.delete(key);
  }
}

function canceled(): CanceledError<unknown> {
  return new CanceledError(undefined);
}

function startFlight<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  options: QueryOptions<T>,
  background: boolean,
): Flight {
  const controller = new AbortController();
  const flight: Flight = { promise: Promise.resolve(), controller, waiters: 0, background, settled: false };
  const previous = entries.get(key);
  flight.promise = fetcher(controller.signal).then(
    (value) => {
      flight.settled = true;
      // Released by an invalidation, a clear or a force: stores nothing.
      if (inFlight.get(key) !== flight) return value;
      inFlight.delete(key);
      if (pendingWrites > 0) return value;
      const at = now();
      entries.set(key, { value, fetchedAt: at, expiresAt: at + options.staleMs });
      if (options.keepLastKnown) lastKnown.set(key, { value, fetchedAt: at });
      sweep(at);
      if (background && previous && !sameJson(previous.value, value)) {
        options.onRevalidated?.();
        for (const listener of revalidationListeners.get(key) ?? []) listener(options.clone(value as T));
      }
      return value;
    },
    (error: unknown) => {
      flight.settled = true;
      if (inFlight.get(key) === flight) inFlight.delete(key);
      throw error;
    },
  );
  inFlight.set(key, flight);
  return flight;
}

function sameJson(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

// Waits for the shared request with this caller's signal. When the
// last waiter gives up, the network request is cancelled and released.
function waitFor<T>(key: string, flight: Flight, clone: (value: T) => T, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(canceled());
  flight.waiters += 1;
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const leave = () => {
      done = true;
      flight.waiters -= 1;
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      if (done) return;
      leave();
      if (flight.waiters === 0 && !flight.background && !flight.settled) {
        if (inFlight.get(key) === flight) inFlight.delete(key);
        flight.controller.abort();
      }
      reject(canceled());
    };
    signal?.addEventListener('abort', onAbort);
    flight.promise.then(
      (value) => {
        if (done) return;
        leave();
        resolve(clone(value as T));
      },
      (error: unknown) => {
        if (done) return;
        leave();
        reject(error);
      },
    );
  });
}

function revalidate<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>, options: QueryOptions<T>): void {
  if (inFlight.has(key)) return;
  // Background failure: the stale copy remains until it expires.
  startFlight(key, fetcher, options, true).promise.catch(() => undefined);
}

/**
 * Reads `key` from the cache or the network (see rules at the top of the file). The
 * fetcher receives its own signal (cancelled only when nobody is waiting).
 */
export function cachedQuery<T>(
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  options: QueryOptions<T>,
  call: CachedQueryCall = {},
): Promise<T> {
  const { signal, force = false } = call;
  if (signal?.aborted) return Promise.reject(canceled());
  getChannel();
  const at = now();
  const entry = entries.get(key);
  if (entry && !force) {
    const age = at - entry.fetchedAt;
    if (age < options.freshMs) return Promise.resolve(options.clone(entry.value as T));
    if (age < options.staleMs) {
      revalidate(key, fetcher, options);
      return Promise.resolve(options.clone(entry.value as T));
    }
    entries.delete(key);
  }
  if (force) entries.delete(key);
  let flight = inFlight.get(key);
  // With force, an older in-flight request may no longer reflect what one
  // wants to see: starts another (the old one delivers to whoever was waiting, without storing).
  if (!flight || force) flight = startFlight(key, fetcher, options, false);
  return waitFor(key, flight, options.clone, signal);
}

export interface InvalidateOptions {
  // Write that the service itself will correct in the "last known" (see
  // patchLastKnown): does not delete it.
  keepLastKnown?: boolean;
  // Notify the other tabs (false when the notice came from them).
  broadcast?: boolean;
}

function dropMatching(match: (key: string) => boolean, keepKnown: boolean): void {
  for (const key of [...entries.keys()]) {
    if (!match(key)) continue;
    entries.delete(key);
  }
  for (const [key, flight] of [...inFlight]) {
    if (!match(key)) continue;
    inFlight.delete(key);
    if (flight.waiters === 0) flight.controller.abort();
  }
  if (!keepKnown) {
    for (const key of [...lastKnown.keys()]) {
      if (match(key)) lastKnown.delete(key);
    }
  }
}

/**
 * Deletes the entries whose keys pass the filter (all without filter) and
 * releases their in-flight requests.
 */
export function invalidateQueries(match: (key: string) => boolean = () => true, options: InvalidateOptions = {}): void {
  dropMatching(match, options.keepLastKnown ?? false);
  if (options.broadcast ?? true) broadcast('invalidate');
}

/**
 * Marks the start of a write that invalidates the cache. Call the returned
 * function when it ends (success or error), before invalidating.
 */
export function trackWrite(): () => void {
  pendingWrites += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    pendingWrites = Math.max(0, pendingWrites - 1);
  };
}

function dropEverything(): void {
  entries.clear();
  lastKnown.clear();
  for (const flight of inFlight.values()) {
    if (flight.waiters === 0) flight.controller.abort();
  }
  inFlight.clear();
  forgetInFlightGets();
}

/** Deletes everything (logout, session ended, user switch). */
export function clearQueryCache(options: { broadcast?: boolean } = {}): void {
  dropEverything();
  if (options.broadcast ?? true) broadcast('clear');
}

/**
 * Owner of the stored data (id of this tab's user). Changing from one
 * user to another, or to none, clears the cache. From none to a
 * user does not clear: what was requested before the profile arrived is already theirs.
 */
export function setQueryCacheOwner(userId: string | null): void {
  if (owner !== null && owner !== userId) clearQueryCache({ broadcast: false });
  owner = userId;
}

/**
 * Receives (a copy of) the new value whenever a background revalidation
 * of `key` brings different data. A request released by a write or a clear
 * never gets here. Returns the unsubscribe.
 */
export function subscribeToRevalidated<T>(key: string, listener: (value: T) => void): () => void {
  const listeners = revalidationListeners.get(key) ?? new Set();
  revalidationListeners.set(key, listeners);
  const entry = listener as (value: unknown) => void;
  listeners.add(entry);
  return () => {
    listeners.delete(entry);
    if (listeners.size === 0 && revalidationListeners.get(key) === listeners) revalidationListeners.delete(key);
  };
}

/**
 * Last known value of `key` (even after being invalidated by a
 * write the service corrected), if not older than maxAgeMs.
 * Only serves for approximate counts without going to the network (achievements, F-18).
 */
export function peekLastKnown<T>(key: string, maxAgeMs: number, clone: (value: T) => T): T | undefined {
  const known = lastKnown.get(key);
  if (!known || now() - known.fetchedAt >= maxAgeMs) return undefined;
  return clone(known.value as T);
}

/** Applies a correction to the last known value (new copy, no mutation). */
export function patchLastKnown<T>(key: string, patch: (value: T) => T): void {
  const known = lastKnown.get(key);
  if (!known) return;
  lastKnown.set(key, { value: patch(known.value as T), fetchedAt: known.fetchedAt });
}

/** Forgets the last known value (correction impossible to apply). */
export function forgetLastKnown(key: string): void {
  lastKnown.delete(key);
}

// Tests only: initial state, no channel.
export function resetQueryCacheForTests(): void {
  dropEverything();
  revalidationListeners.clear();
  owner = null;
  pendingWrites = 0;
  channel?.close();
  channel = undefined;
}

// Tests only: simulates a message from another tab.
export function receiveBroadcastForTests(message: BroadcastMessage): void {
  applyRemote(message);
}
