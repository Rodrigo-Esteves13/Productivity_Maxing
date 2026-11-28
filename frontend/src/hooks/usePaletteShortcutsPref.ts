import { readPersisted, usePersistedState, type PersistedCodec } from './usePersistedState';

export const PALETTE_SHORTCUTS_KEY = 'palette-shortcuts-enabled';
const DEFAULT_ENABLED = true;

const CODEC: PersistedCodec<boolean> = {
  parse: (raw) => (raw === null ? DEFAULT_ENABLED : raw === 'true'),
};

export function readPaletteShortcutsEnabled(): boolean {
  return readPersisted(PALETTE_SHORTCUTS_KEY, CODEC);
}

// "?", "g" + letter and palette recents on/off (per device). Several
// instances (Host, palette, Profile) stay in sync.
// Ctrl/Cmd+K never depends on this.
export function usePaletteShortcutsPref() {
  const [enabled, setEnabled] = usePersistedState(PALETTE_SHORTCUTS_KEY, CODEC);
  return { enabled, setEnabled, isDefault: enabled === DEFAULT_ENABLED };
}
