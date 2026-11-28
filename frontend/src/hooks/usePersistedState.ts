import { useCallback, useSyncExternalStore } from 'react';

// State saved in localStorage (F-30). All instances of the same key, in this
// tab (listeners) and in the others (`storage` event), see the same value.
// Only writes when someone changes the value, never on mount. If storage
// refuses the write (blocked, full), the value stays in memory in this tab.

export interface PersistedCodec<T> {
  // Receives the stored text (null if there is nothing) and returns a valid value.
  parse: (raw: string | null) => T;
  // Text to store; null deletes the key. By default String(value).
  serialize?: (value: T) => string | null;
}

interface CacheEntry {
  raw: string | null;
  codec: unknown;
  value: unknown;
}

// Same stored text => same object (useSyncExternalStore requires it).
const cache = new Map<string, CacheEntry>();
const unsaved = new Map<string, unknown>();
const listeners = new Map<string, Set<() => void>>();

export function readPersisted<T>(key: string, codec: PersistedCodec<T>): T {
  if (unsaved.has(key)) return unsaved.get(key) as T;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    // No storage: the default value applies.
  }
  const hit = cache.get(key);
  if (hit && hit.raw === raw && hit.codec === codec) return hit.value as T;
  let value: T;
  try {
    value = codec.parse(raw);
  } catch {
    value = codec.parse(null);
  }
  cache.set(key, { raw, codec, value });
  return value;
}

export function writePersisted<T>(key: string, codec: PersistedCodec<T>, value: T): void {
  try {
    const raw = codec.serialize ? codec.serialize(value) : String(value);
    if (raw === null) localStorage.removeItem(key);
    else localStorage.setItem(key, raw);
    unsaved.delete(key);
    cache.set(key, { raw, codec, value });
  } catch {
    unsaved.set(key, value);
  }
  listeners.get(key)?.forEach((listener) => listener());
}

function subscribeToKey(key: string, listener: () => void): () => void {
  const forKey = listeners.get(key) ?? new Set<() => void>();
  listeners.set(key, forKey.add(listener));
  // key null: another tab called localStorage.clear().
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== key) return;
    unsaved.delete(key);
    listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    forKey.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

// `codec` must be a module constant (or stable between renders).
export function usePersistedState<T>(key: string, codec: PersistedCodec<T>) {
  const subscribe = useCallback((listener: () => void) => subscribeToKey(key, listener), [key]);
  const value = useSyncExternalStore(
    subscribe,
    () => readPersisted(key, codec),
    () => codec.parse(null),
  );

  // Like setState: accepts the new value or a function over the current one.
  const setValue = useCallback(
    (next: T | ((previous: T) => T)) => {
      const resolved =
        typeof next === 'function' ? (next as (previous: T) => T)(readPersisted(key, codec)) : next;
      writePersisted(key, codec, resolved);
    },
    [key, codec],
  );

  return [value, setValue] as const;
}

// Booleanos guardados como "true" / "false".
export const OFF_BY_DEFAULT: PersistedCodec<boolean> = { parse: (raw) => raw === 'true' };
export const ON_BY_DEFAULT: PersistedCodec<boolean> = { parse: (raw) => raw !== 'false' };
