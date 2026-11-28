import { DEFAULT_LANGUAGE, type LanguageCode } from './languages';
import { detectLanguage } from './storage';

export type Dictionary = Record<string, string>;
export type TranslateVars = Record<string, string | number>;
type Loader = () => Promise<Dictionary>;
export type DictionaryPart = 'core' | 'rest';
export type SplitLoaders = Record<DictionaryPart, Record<LanguageCode, Loader>>;

// Each language comes in two chunks (F-43), both only for the language in use:
// - core: the keys of the startup code (login, global hosts, toasts,
//   utils with translateNow). I18nProvider only waits for this one before the
//   first render.
// - rest: everything else. Starts downloading right after the core, and everything
//   loaded through lazyWithPreload (pages, palette, occasional modals) waits for
//   it before mounting.
// The split is computed at build time by scripts/i18n-split.ts. Without the plugin (dev,
// tests) the core carries the whole dictionary and the rest is empty.
const LOADERS: SplitLoaders = {
  core: {
    en: () => import('./split/en.core').then((m) => m.dict),
    pt: () => import('./split/pt.core').then((m) => m.dict),
    es: () => import('./split/es.core').then((m) => m.dict),
    zh: () => import('./split/zh.core').then((m) => m.dict),
    ja: () => import('./split/ja.core').then((m) => m.dict),
    ko: () => import('./split/ko.core').then((m) => m.dict),
    fr: () => import('./split/fr.core').then((m) => m.dict),
    de: () => import('./split/de.core').then((m) => m.dict),
  },
  rest: {
    en: () => import('./split/en.rest').then((m) => m.dict),
    pt: () => import('./split/pt.rest').then((m) => m.dict),
    es: () => import('./split/es.rest').then((m) => m.dict),
    zh: () => import('./split/zh.rest').then((m) => m.dict),
    ja: () => import('./split/ja.rest').then((m) => m.dict),
    ko: () => import('./split/ko.rest').then((m) => m.dict),
    fr: () => import('./split/fr.rest').then((m) => m.dict),
    de: () => import('./split/de.rest').then((m) => m.dict),
  },
};

// Only for the error/maintenance screen, which can appear before any
// dictionary arrives: never shows the raw key.
const CORE_FALLBACK: Dictionary = {
  'common.reload': 'Reload',
  'common.tryAgain': 'Try again',
  'common.error.title': 'Something went wrong',
  'common.error.body': "The app hit an unexpected error. It's been reported - reloading usually fixes it.",
  'common.maintenance.title': 'Down for maintenance',
  'common.maintenance.body': "We're doing some quick upkeep. This shouldn't take long - check back in a few minutes.",
};

export function createDictionaryStore(loaders: SplitLoaders) {
  const parts: Record<DictionaryPart, Map<LanguageCode, Dictionary>> = { core: new Map(), rest: new Map() };
  const pending: Record<DictionaryPart, Map<LanguageCode, Promise<void>>> = { core: new Map(), rest: new Map() };
  // Core + rest of each language, already merged (what translateIn reads).
  const merged = new Map<LanguageCode, Dictionary>();
  const listeners = new Set<() => void>();
  let version = 0;

  // Loads a part (only once). Rejects if the chunk fails (e.g. no
  // network) and the next call requests it again.
  function loadPart(part: DictionaryPart, lang: LanguageCode): Promise<void> {
    if (parts[part].has(lang)) return Promise.resolve();
    let request = pending[part].get(lang);
    if (!request) {
      request = loaders[part][lang]()
        .then((dict) => {
          parts[part].set(lang, dict);
          merged.set(lang, { ...parts.core.get(lang), ...parts.rest.get(lang) });
          version += 1;
          listeners.forEach((listener) => listener());
        })
        .finally(() => pending[part].delete(lang));
      pending[part].set(lang, request);
    }
    return request;
  }

  return {
    loadCore: (lang: LanguageCode) => loadPart('core', lang),
    // Core and rest in parallel.
    loadFull: (lang: LanguageCode) =>
      Promise.all([loadPart('core', lang), loadPart('rest', lang)]).then(() => undefined),
    isCoreLoaded: (lang: LanguageCode) => parts.core.has(lang),
    isFullLoaded: (lang: LanguageCode) => parts.core.has(lang) && parts.rest.has(lang),
    // Changes whenever a part arrives: I18nProvider renders again.
    getVersion: () => version,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // Missing key in the language (or part not loaded yet) -> English, if
    // already loaded -> minimal texts of the error screen -> the key
    // itself (never an empty text).
    translateIn(lang: LanguageCode, key: string, vars?: TranslateVars): string {
      const template = merged.get(lang)?.[key] ?? merged.get(DEFAULT_LANGUAGE)?.[key] ?? CORE_FALLBACK[key] ?? key;
      if (!vars) return template;
      return template.replace(/\{(\w+)\}/g, (_, name: string) =>
        vars[name] !== undefined ? String(vars[name]) : `{${name}}`,
      );
    },
  };
}

const store = createDictionaryStore(LOADERS);

export const {
  loadCore: loadCoreDictionary,
  loadFull: loadFullDictionary,
  isCoreLoaded,
  isFullLoaded,
  getVersion: getDictionaryVersion,
  subscribe: subscribeDictionaries,
  translateIn,
} = store;

// For whoever mounts code outside the core (lazyWithPreload): whole dictionary
// of the saved language. If it fails, tries English, like the first render of
// I18nProvider; if not even that arrives, rejects (the component treats it as a
// failed chunk: ErrorBoundary, and the next request tries again).
export function loadFullForActiveLanguage(): Promise<void> {
  return loadFullDictionary(detectLanguage()).catch(() => loadFullDictionary(DEFAULT_LANGUAGE));
}

// t() with a new identity per language and per dictionary version: when the
// rest arrives, memoized components translate again. The version only
// goes in as an argument so the memo (and the React Compiler) take it into account.
export function createTranslator(lang: LanguageCode, _dictionaryVersion: number) {
  return (key: string, vars?: TranslateVars) => translateIn(lang, key, vars);
}
