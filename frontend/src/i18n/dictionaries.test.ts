import { describe, expect, it, vi } from 'vitest';
import { createDictionaryStore, type Dictionary, type SplitLoaders } from './dictionaries';
import { LANGUAGES, type LanguageCode } from './languages';

type Parts = Partial<Record<LanguageCode, { core?: Dictionary; rest?: Dictionary }>>;

// Fake loaders: return whatever is in `parts`; `failing` rejects.
function fakeLoaders(parts: Parts, failing: Set<string> = new Set()) {
  const calls: string[] = [];
  const build = (part: 'core' | 'rest') =>
    Object.fromEntries(
      LANGUAGES.map(({ code }) => [
        code,
        () => {
          calls.push(`${code}.${part}`);
          if (failing.has(`${code}.${part}`)) return Promise.reject(new Error('offline'));
          return Promise.resolve(parts[code]?.[part] ?? {});
        },
      ]),
    ) as SplitLoaders['core'];
  return { loaders: { core: build('core'), rest: build('rest') }, calls };
}

describe('createDictionaryStore', () => {
  it('with only the core: translates its keys; the rest falls back to English and then to the key', async () => {
    const { loaders } = fakeLoaders({ pt: { core: { 'a.core': 'Nucleo' }, rest: { 'a.rest': 'Resto' } } });
    const store = createDictionaryStore(loaders);
    await store.loadCore('pt');
    expect(store.isCoreLoaded('pt')).toBe(true);
    expect(store.isFullLoaded('pt')).toBe(false);
    expect(store.translateIn('pt', 'a.core')).toBe('Nucleo');
    expect(store.translateIn('pt', 'a.rest')).toBe('a.rest');
    expect(store.translateIn('pt', 'common.reload')).toBe('Reload');
  });

  it('loadFull merges core and rest, and notifies subscribers on each part', async () => {
    const { loaders } = fakeLoaders({ pt: { core: { 'a.core': 'Nucleo' }, rest: { 'a.rest': 'Ola {name}' } } });
    const store = createDictionaryStore(loaders);
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getVersion();
    await store.loadFull('pt');
    expect(store.isFullLoaded('pt')).toBe(true);
    expect(store.translateIn('pt', 'a.core')).toBe('Nucleo');
    expect(store.translateIn('pt', 'a.rest', { name: 'Ana' })).toBe('Ola Ana');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getVersion()).toBe(before + 2);
  });

  it('requests each part only once, even with parallel calls', async () => {
    const { loaders, calls } = fakeLoaders({ pt: { core: {}, rest: {} } });
    const store = createDictionaryStore(loaders);
    await Promise.all([store.loadCore('pt'), store.loadFull('pt'), store.loadFull('pt')]);
    await store.loadFull('pt');
    expect(calls.sort()).toEqual(['pt.core', 'pt.rest']);
  });

  it('if the rest fails, it rejects and the next call requests it again', async () => {
    const failing = new Set(['pt.rest']);
    const { loaders, calls } = fakeLoaders({ pt: { core: { k: 'v' }, rest: { r: 'R' } } }, failing);
    const store = createDictionaryStore(loaders);
    await expect(store.loadFull('pt')).rejects.toThrow('offline');
    expect(store.isCoreLoaded('pt')).toBe(true);
    failing.clear();
    await store.loadFull('pt');
    expect(store.translateIn('pt', 'r')).toBe('R');
    expect(calls.filter((c) => c === 'pt.rest')).toHaveLength(2);
    expect(calls.filter((c) => c === 'pt.core')).toHaveLength(1);
  });

  it('key missing in the language uses English if it is loaded', async () => {
    const { loaders } = fakeLoaders({ pt: { core: {} }, en: { core: { k: 'English' } } });
    const store = createDictionaryStore(loaders);
    await Promise.all([store.loadCore('pt'), store.loadCore('en')]);
    expect(store.translateIn('pt', 'k')).toBe('English');
  });
});
