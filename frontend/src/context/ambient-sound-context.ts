import { createContext } from 'react';
import type { AmbientKind } from '../lib/ambientNoise';

// Background sound shared app-wide: the audio engine lives in the provider
// (mounted once), so it keeps playing when switching pages.
export interface AmbientSoundContextType {
  kind: AmbientKind;
  // 0 a 1.
  volume: number;
  isPlaying: boolean;
  // The browser could not play (Web Audio unavailable or blocked).
  failed: boolean;
  // Must be called from a click (autoplay). Without `kind` uses the saved one.
  play: (kind?: AmbientKind) => void;
  stop: () => void;
  toggle: () => void;
  setKind: (kind: AmbientKind) => void;
  setVolume: (volume: number) => void;
}

export const AmbientSoundContext = createContext<AmbientSoundContextType | undefined>(undefined);
