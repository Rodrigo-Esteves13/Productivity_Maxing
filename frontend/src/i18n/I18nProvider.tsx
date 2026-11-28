import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { I18nContext } from './i18n-context';
import { DEFAULT_LANGUAGE, type LanguageCode } from './languages';
import { applyLanguage, detectLanguage, saveLanguage } from './storage';
import {
  createTranslator,
  getDictionaryVersion,
  isCoreLoaded,
  loadCoreDictionary,
  loadFullDictionary,
  subscribeDictionaries,
} from './dictionaries';

// Starts downloading the core of the saved language as soon as the module is
// evaluated, in parallel with the rest of the app (not only after the first render).
void loadCoreDictionary(detectLanguage()).catch(() => undefined);

export default function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<LanguageCode>(detectLanguage);
  const [ready, setReady] = useState(() => isCoreLoaded(lang));
  const dictionaryVersion = useSyncExternalStore(subscribeDictionaries, getDictionaryVersion);

  // First load: waits only for the CORE of the active language (the startup code
  // only uses its keys) to avoid flashing in English. If it fails
  // (offline and no cache), tries English; if not even that arrives, carries on
  // instead of blocking the app.
  useEffect(() => {
    if (ready) return;
    let cancelled = false;
    loadCoreDictionary(lang)
      .catch(() => loadCoreDictionary(DEFAULT_LANGUAGE))
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [lang, ready]);

  // Right after the core: the rest of the language, so the pages (which wait
  // for it in lazyWithPreload) find it already loaded.
  useEffect(() => {
    if (!ready) return;
    void loadFullDictionary(lang).catch(() => undefined);
  }, [lang, ready]);

  // Language change: only switches after the new dictionary arrives WHOLE
  // (core and rest). If it fails, stays on the current language (nothing half translated).
  const setLang = useCallback((code: LanguageCode) => {
    void loadFullDictionary(code)
      .then(() => {
        saveLanguage(code);
        applyLanguage(code);
        setLangState(code);
      })
      .catch(() => undefined);
  }, []);

  const t = useMemo(() => createTranslator(lang, dictionaryVersion), [lang, dictionaryVersion]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  if (!ready) return null;
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
