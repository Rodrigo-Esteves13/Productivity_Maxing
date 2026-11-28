import { useCallback } from 'react';
import { AMBIENT_KINDS, type AmbientKind } from '../lib/ambientNoise';
import { usePersistedState, type PersistedCodec } from './usePersistedState';

const STORAGE_KEY = 'pm-focus-ambient';
const DEFAULT_PREF: AmbientPref = { kind: 'brown', volume: 0.3 };

export interface AmbientPref {
  kind: AmbientKind;
  // 0 a 1.
  volume: number;
}

const CODEC: PersistedCodec<AmbientPref> = {
  parse: (stored) => {
    try {
      const raw = JSON.parse(stored ?? 'null') as Partial<AmbientPref> | null;
      const kind = AMBIENT_KINDS.find((k) => k === raw?.kind) ?? DEFAULT_PREF.kind;
      const volume =
        typeof raw?.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : DEFAULT_PREF.volume;
      return { kind, volume };
    } catch {
      return DEFAULT_PREF;
    }
  },
  serialize: (pref) => JSON.stringify(pref),
};

// Last sound and volume chosen in Focus (per device). Never stores
// "playing": the sound only starts with a click, because of autoplay.
export function useAmbientSoundPref() {
  const [pref, setPref] = usePersistedState(STORAGE_KEY, CODEC);

  const reset = useCallback(() => setPref(DEFAULT_PREF), [setPref]);

  return { pref, setPref, reset };
}
