import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hasUnseenAnnouncement, LEGACY_STORAGE_KEY, STORAGE_KEY } from './classGroupSeen';

describe('classGroupSeen', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('moves what was seen under the old key to the new one', () => {
    store.set(LEGACY_STORAGE_KEY, JSON.stringify({ c1: '2026-01-02T00:00:00.000Z' }));
    expect(hasUnseenAnnouncement('c1', '2026-01-01T00:00:00.000Z')).toBe(false);
    expect(store.has(LEGACY_STORAGE_KEY)).toBe(false);
    expect(store.get(STORAGE_KEY)).toContain('c1');
  });
});
