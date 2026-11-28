import { useEffect } from 'react';
import { readPersisted, usePersistedState, type PersistedCodec } from './usePersistedState';

export type FontScale = 'normal' | 'large' | 'larger' | 'largest';

// Themes: "nightshade" (dark purple) is the original. The others redefine
// the same color variables in styles/themes.css. "system" follows the
// operating system (light -> light, dark -> nightshade).
export type ThemeId = 'system' | 'nightshade' | 'midnight' | 'light' | 'ocean' | 'forest' | 'sunset';

export interface ThemeOption {
  id: ThemeId;
  // Colors only for the preview in the picker (background, card, accent).
  preview: { bg: string; card: string; accent: string };
}

export const THEME_OPTIONS: ThemeOption[] = [
  { id: 'nightshade', preview: { bg: '#0d0920', card: '#1b1433', accent: '#a52ff0' } },
  { id: 'midnight', preview: { bg: '#0c0c0e', card: '#18181c', accent: '#8b5cf6' } },
  { id: 'light', preview: { bg: '#f6f5fb', card: '#ffffff', accent: '#6d28d9' } },
  { id: 'ocean', preview: { bg: '#0a1222', card: '#131f35', accent: '#3b82f6' } },
  { id: 'forest', preview: { bg: '#0a150f', card: '#14261c', accent: '#10b981' } },
  { id: 'sunset', preview: { bg: '#130e07', card: '#241b10', accent: '#f59e0b' } },
];

export interface AccessibilityPrefs {
  fontScale: FontScale;
  highContrast: boolean;
  theme: ThemeId;
  // Alternative palette for states (good/bad/warning) without relying on green/red.
  colorblind: boolean;
  // Forces less motion (besides following the operating system setting).
  reduceMotion: boolean;
  // Vibration + short animation when completing tasks (see completionFeedback.ts).
  celebrate: boolean;
}

const STORAGE_KEY = 'accessibility-prefs';

const DEFAULT_PREFS: AccessibilityPrefs = {
  fontScale: 'normal',
  highContrast: false,
  theme: 'nightshade',
  colorblind: false,
  reduceMotion: false,
  celebrate: true,
};

const FONT_SCALE_VALUES: Record<FontScale, string> = {
  normal: '1',
  large: '1.125',
  larger: '1.25',
  largest: '1.5',
};

const CODEC: PersistedCodec<AccessibilityPrefs> = {
  parse: (raw) => {
    if (!raw) return DEFAULT_PREFS;
    try {
      return { ...DEFAULT_PREFS, ...JSON.parse(raw) };
    } catch {
      return DEFAULT_PREFS;
    }
  },
  serialize: (prefs) => JSON.stringify(prefs),
};

export function loadPrefs(): AccessibilityPrefs {
  return readPersisted(STORAGE_KEY, CODEC);
}

function resolveTheme(theme: ThemeId): Exclude<ThemeId, 'system'> {
  if (theme !== 'system') return theme;
  const prefersLight =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches;
  return prefersLight ? 'light' : 'nightshade';
}

// Applies the prefs straight to <html>, not to any component tree - font
// size, contrast and theme need to affect every page, not just whichever one
// last rendered the settings toggle.
export function applyToDocument(prefs: AccessibilityPrefs): void {
  const root = document.documentElement;
  root.style.setProperty('--font-scale', FONT_SCALE_VALUES[prefs.fontScale] ?? '1');

  const toggle = (name: string, value: string | null) =>
    value === null ? root.removeAttribute(name) : root.setAttribute(name, value);

  toggle('data-contrast', prefs.highContrast ? 'high' : null);
  toggle('data-colorblind', prefs.colorblind ? 'true' : null);
  toggle('data-motion', prefs.reduceMotion ? 'reduced' : null);

  const theme = resolveTheme(prefs.theme);
  // The original theme needs no attribute (it is the default :root).
  toggle('data-theme', theme === 'nightshade' ? null : theme);

  // Phone status bar with the theme background color (before it was always
  // purple, clashing with the dark app).
  const background = getComputedStyle(root).getPropertyValue('--color-neutral-950').trim();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && background) meta.setAttribute('content', background);
}

// Called before the first render (main.tsx): avoids the "flash" of the
// default theme until React mounts.
export function applyStoredPrefs(): void {
  applyToDocument(loadPrefs());
}

// Mounted once at the app root (see AccessibilityEffects) so the saved
// preference is re-applied on every fresh page load, even if the user
// never visits the Profile page in that session. Also used directly by
// the Profile settings UI to read/change the preference.
export function useAccessibilityPrefs() {
  const [prefs, setPrefs] = usePersistedState(STORAGE_KEY, CODEC);

  useEffect(() => {
    applyToDocument(prefs);
  }, [prefs]);

  // "system": follows the system light/dark change in real time.
  useEffect(() => {
    if (prefs.theme !== 'system' || !window.matchMedia) return;
    const query = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => applyToDocument(prefs);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [prefs]);

  const setFontScale = (fontScale: FontScale) => setPrefs((prev) => ({ ...prev, fontScale }));
  const toggleHighContrast = () => setPrefs((prev) => ({ ...prev, highContrast: !prev.highContrast }));
  const setTheme = (theme: ThemeId) => setPrefs((prev) => ({ ...prev, theme }));
  const toggleColorblind = () => setPrefs((prev) => ({ ...prev, colorblind: !prev.colorblind }));
  const toggleReduceMotion = () => setPrefs((prev) => ({ ...prev, reduceMotion: !prev.reduceMotion }));
  const toggleCelebrate = () => setPrefs((prev) => ({ ...prev, celebrate: !prev.celebrate }));

  return { ...prefs, setFontScale, toggleHighContrast, setTheme, toggleColorblind, toggleReduceMotion, toggleCelebrate };
}
