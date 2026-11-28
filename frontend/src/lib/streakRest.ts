// Streak rest modes (Opal style). 'none' is the original behaviour.
export type StreakRestMode = 'none' | 'weekends' | 'weeklyFreeze';

export const STREAK_REST_MODES: readonly StreakRestMode[] = ['none', 'weekends', 'weeklyFreeze'];
export const DEFAULT_STREAK_REST_MODE: StreakRestMode = 'none';

export function isStreakRestMode(value: unknown): value is StreakRestMode {
  return typeof value === 'string' && (STREAK_REST_MODES as readonly string[]).includes(value);
}
