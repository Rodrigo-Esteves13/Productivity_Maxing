import { ACCOUNT_SCOPED_KEYS, accountStorageKey } from './storageKeys';
// Milestone achievements. Pure and no DB: everything computed from profile numbers.
export const BADGE_METRICS = ['completed', 'streak', 'projects'] as const;
export type BadgeMetric = (typeof BADGE_METRICS)[number];

export const BADGE_TARGETS: Record<BadgeMetric, readonly number[]> = {
  completed: [1, 10, 50, 100, 500],
  streak: [3, 7, 30, 100],
  projects: [1, 5],
};

export interface BadgeProgress {
  metric: BadgeMetric;
  target: number;
  value: number;
  earned: boolean;
}

export type BadgeValues = Record<BadgeMetric, number>;

export function computeBadges(values: BadgeValues): BadgeProgress[] {
  return BADGE_METRICS.flatMap((metric) =>
    BADGE_TARGETS[metric].map((target) => ({
      metric,
      target,
      value: Math.min(values[metric], target),
      earned: values[metric] >= target,
    })),
  );
}

// i18n key of the name: the singular (target 1) has its own text.
export function badgeLabelKey(badge: Pick<BadgeProgress, 'metric' | 'target'>): string {
  const singular = badge.target === 1 && (badge.metric === 'completed' || badge.metric === 'projects');
  return singular ? `badges.${badge.metric}One` : `badges.${badge.metric}`;
}

export function badgeId(badge: Pick<BadgeProgress, 'metric' | 'target'>): string {
  return `${badge.metric}:${badge.target}`;
}

export const EARNED_BADGES_STORAGE_KEY = 'pmaxing.earnedBadges';

/** null = no comparison baseline on this device yet. */
export function readEarnedBadgeIds(): string[] | null {
  try {
    const raw = localStorage.getItem(EARNED_BADGES_STORAGE_KEY);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : null;
  } catch {
    return null;
  }
}

export function saveEarnedBadgeIds(ids: readonly string[]): void {
  try {
    localStorage.setItem(EARNED_BADGES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // no storage: the notice may repeat in a later session
  }
}

export function earnedIds(badges: readonly BadgeProgress[]): string[] {
  return badges.filter((b) => b.earned).map(badgeId);
}

/** Achievements earned that were not yet in the baseline; empty without one (only seeds). */
export function newlyEarned(previous: readonly string[] | null, badges: readonly BadgeProgress[]): BadgeProgress[] {
  if (previous === null) return [];
  return badges.filter((b) => b.earned && !previous.includes(badgeId(b)));
}

export function readBestStreak(): number {
  try {
    const raw = Number(localStorage.getItem(accountStorageKey(ACCOUNT_SCOPED_KEYS.bestStreak)));
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  } catch {
    return 0;
  }
}

/** Stores and returns the best streak seen on this device (never goes down). */
export function rememberBestStreak(current: number): number {
  const best = Math.max(readBestStreak(), current);
  try {
    localStorage.setItem(accountStorageKey(ACCOUNT_SCOPED_KEYS.bestStreak), String(best));
  } catch {
    // no storage: the current value stays valid in this session
  }
  return best;
}
