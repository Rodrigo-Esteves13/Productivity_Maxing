// Money privacy mode: hides values ON SCREEN (does not protect data).
export const PRIVACY_STORAGE_KEY = 'pmaxing.finance.privacy';
export const PRIVACY_REVEAL_MS = 5_000;
export const PRIVACY_IDLE_MS = 120_000;
export const PRIVACY_MASK = '••••';
/** Events that count as activity (restart the inactivity clock). */
export const PRIVACY_ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'touchstart'] as const;

export interface PrivacyPref {
  /** Valores escondidos agora. */
  enabled: boolean;
  /** The person already turned the mode on: it turns itself back on when the tab hides or goes idle. */
  armed: boolean;
}

export const DEFAULT_PRIVACY_PREF: PrivacyPref = { enabled: false, armed: false };

export function parsePrivacyPref(raw: string | null): PrivacyPref {
  if (!raw) return DEFAULT_PRIVACY_PREF;
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === 'object') {
      const { enabled, armed } = value as Partial<PrivacyPref>;
      return { enabled: enabled === true, armed: armed === true };
    }
  } catch {
    // Invalid JSON: back to the default value.
  }
  return DEFAULT_PRIVACY_PREF;
}

export function readPrivacyPref(): PrivacyPref {
  try {
    return parsePrivacyPref(localStorage.getItem(PRIVACY_STORAGE_KEY));
  } catch {
    return DEFAULT_PRIVACY_PREF;
  }
}

export function writePrivacyPref(pref: PrivacyPref): void {
  try {
    localStorage.setItem(PRIVACY_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // Storage blocked: the mode works only in this session.
  }
}

/** Text of a value: the real one, or the mask when hidden. */
export function maskText(text: string, hidden: boolean): string {
  return hidden ? PRIVACY_MASK : text;
}

/** Ligar o modo arma o re-bloqueio automatico; desligar mantem-no armado. */
export function togglePrivacyPref(pref: PrivacyPref): PrivacyPref {
  return { enabled: !pref.enabled, armed: pref.armed || !pref.enabled };
}

/** Re-lock (tab hidden or inactivity): only if the person has already used the mode. */
export function relockPrivacyPref(pref: PrivacyPref): PrivacyPref {
  return pref.armed && !pref.enabled ? { ...pref, enabled: true } : pref;
}
