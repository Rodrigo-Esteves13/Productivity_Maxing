import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { hasShortcutsOffZone, shouldIgnoreShortcut } from '../lib/shortcutGuards';
import { advanceSequence, HELP_KEY, INITIAL_SEQUENCE, type SequenceState } from '../lib/shortcutSequence';

// "?" opens the shortcut help; "g" + letter navigates. Ignored with
// modifiers, while typing in a field, with a modal open or on a screen with
// its own keyboard (data-shortcuts-off). Listens in the capture phase: so
// "g n" is consumed here and the page shortcuts (e.g. "n" in Tasks) do not
// fire at the same time.
export function usePaletteShortcuts(enabled: boolean, onHelp: () => void) {
  const navigate = useNavigate();
  const helpRef = useRef(onHelp);
  useEffect(() => {
    helpRef.current = onHelp;
  }, [onHelp]);

  useEffect(() => {
    if (!enabled) return;
    let state: SequenceState = INITIAL_SEQUENCE;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreShortcut(e, document) || hasShortcutsOffZone(document)) {
        state = INITIAL_SEQUENCE;
        return;
      }
      if (e.key === HELP_KEY) {
        e.preventDefault();
        state = INITIAL_SEQUENCE;
        helpRef.current();
        return;
      }
      if (e.key.length !== 1) return;
      const result = advanceSequence(state, e.key.toLowerCase(), Date.now());
      state = result.state;
      if (result.consumed) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      if (result.path) navigate(result.path);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled, navigate]);
}
