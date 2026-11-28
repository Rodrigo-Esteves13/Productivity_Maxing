import { detectLanguage } from './storage';
import { translateIn, type TranslateVars } from './dictionaries';

// For code OUTSIDE the React tree (ErrorBoundary, MaintenancePage, utils):
// reads the saved language at the time of the call. Inside components always
// use useI18n().t, which reacts to language changes.
export function translateNow(key: string, vars?: TranslateVars): string {
  return translateIn(detectLanguage(), key, vars);
}
