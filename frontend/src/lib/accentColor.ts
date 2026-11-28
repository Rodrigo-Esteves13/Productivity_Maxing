// App accent color. Violet is the default and takes no attribute
// on <html>; the others activate a block in styles/accents.css that redefines
// the --color-violet-* variables. No green on purpose.
export const ACCENT_IDS = ['violet', 'blue', 'cyan', 'pink', 'orange', 'red', 'amber', 'fuchsia'] as const;
export type AccentId = (typeof ACCENT_IDS)[number];

export const DEFAULT_ACCENT: AccentId = 'violet';
export const ACCENT_STORAGE_KEY = 'accent-color';
export const ACCENT_ATTRIBUTE = 'data-accent';

// Swatch color in the picker (shade 500 of each scale; violet = Nightshade).
export const ACCENT_SWATCHES: Record<AccentId, string> = {
  violet: '#a52ff0',
  blue: '#3b82f6',
  cyan: '#06b6d4',
  pink: '#ec4899',
  orange: '#f97316',
  red: '#ef4444',
  amber: '#f59e0b',
  fuchsia: '#d946ef',
};

// Extra colors unlocked by completed tasks (see lib/avatarTier.ts):
// value = minimum completed tasks. The others are always free.
export const ACCENT_UNLOCK_COMPLETED: Partial<Record<AccentId, number>> = {
  amber: 100,
  fuchsia: 500,
};

// Admins have everything unlocked, regardless of the number of tasks.
export function isAccentUnlocked(id: AccentId, completed: number, isAdmin = false): boolean {
  return isAdmin || completed >= (ACCENT_UNLOCK_COMPLETED[id] ?? 0);
}

export function isAccentId(value: unknown): value is AccentId {
  return typeof value === 'string' && (ACCENT_IDS as readonly string[]).includes(value);
}

// Unknown, corrupted or empty stored value falls back to violet.
export function parseStoredAccent(raw: string | null | undefined): AccentId {
  return isAccentId(raw) ? raw : DEFAULT_ACCENT;
}

export function loadAccent(): AccentId {
  try {
    return parseStoredAccent(localStorage.getItem(ACCENT_STORAGE_KEY));
  } catch {
    return DEFAULT_ACCENT;
  }
}

export function saveAccent(accent: AccentId): void {
  try {
    if (accent === DEFAULT_ACCENT) localStorage.removeItem(ACCENT_STORAGE_KEY);
    else localStorage.setItem(ACCENT_STORAGE_KEY, accent);
  } catch {
    // Without storage the preference just does not survive reloads.
  }
}

export function applyAccent(accent: AccentId): void {
  const root = document.documentElement;
  if (accent === DEFAULT_ACCENT) root.removeAttribute(ACCENT_ATTRIBUTE);
  else root.setAttribute(ACCENT_ATTRIBUTE, accent);
}

// Called before the first render (main.tsx) so there is no violet flash.
export function applyStoredAccent(): void {
  applyAccent(loadAccent());
}
