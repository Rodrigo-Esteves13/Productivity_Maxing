import { useCallback, useState } from 'react';
import { applyAccent, DEFAULT_ACCENT, loadAccent, saveAccent, type AccentId } from '../lib/accentColor';

// State of the accent color picker; applies to <html> and saves in the browser.
// The saved value is applied at startup by applyStoredAccent (main.tsx).
export function useAccentColor() {
  const [accent, setAccentState] = useState<AccentId>(loadAccent);

  const setAccent = useCallback((next: AccentId) => {
    setAccentState(next);
    applyAccent(next);
    saveAccent(next);
  }, []);

  const resetAccent = useCallback(() => setAccent(DEFAULT_ACCENT), [setAccent]);

  return { accent, setAccent, resetAccent, isDefault: accent === DEFAULT_ACCENT };
}
