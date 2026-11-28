import { createContext } from 'react';

export interface PrivacyModeValue {
  /** true = money values hidden on screen. */
  enabled: boolean;
  toggle: () => void;
}

// Without provider (tests, other pages) the mode is off.
export const PrivacyModeContext = createContext<PrivacyModeValue>({ enabled: false, toggle: () => undefined });
