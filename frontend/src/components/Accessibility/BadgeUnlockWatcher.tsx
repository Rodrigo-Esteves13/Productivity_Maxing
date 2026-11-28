import { useEffect } from 'react';
import { getTaskMetadata } from '../../api/metadataService';
import { getUserTasks } from '../../api/tasksService';
import { peekKnownTasks } from '../../api/catalogCache';
import { useAuth } from '../../context/useAuth';
import { useFeedback } from '../../context/useFeedback';
import { useI18n } from '../../i18n/useI18n';
import { badgeLabelKey, computeBadges, earnedIds, newlyEarned, readEarnedBadgeIds, rememberBestStreak, saveEarnedBadgeIds } from '../../lib/badges';
import { TASK_COMPLETED_EVENT } from '../../lib/completionFeedback';
import { readStreakRestMode } from '../../hooks/useStreakRestPref';
import { computeProfileStats, extractProjectTypeKeys } from '../../utils/profileStats';

// Waits for the completion save to finish before rereading the tasks.
const REFRESH_DELAY_MS = 1500;

// No UI: when a task is completed, recomputes the achievements and notifies
// the new ones. The comparison base is kept in localStorage (seeded on the
// Profile page or on the first completion, without notifying old achievements).
// The tasks come from the cache "last known", already corrected by the
// completion itself (F-18); only if there is none (or another write made it uncertain)
// are they downloaded again.
export default function BadgeUnlockWatcher() {
  const { user } = useAuth();
  const { notify } = useFeedback();
  const { t } = useI18n();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return undefined;
    let timer: number | null = null;
    let cancelled = false;

    const refresh = async () => {
      try {
        const known = peekKnownTasks();
        const [tasks, meta] = await Promise.all([known ? Promise.resolve(known) : getUserTasks(), getTaskMetadata()]);
        if (cancelled) return;
        const stats = computeProfileStats(tasks, extractProjectTypeKeys(meta.taskTypes), readStreakRestMode());
        const badges = computeBadges({
          completed: stats.completed,
          streak: rememberBestStreak(stats.streak),
          projects: stats.projects,
        });
        const fresh = newlyEarned(readEarnedBadgeIds(), badges);
        saveEarnedBadgeIds(earnedIds(badges));
        for (const badge of fresh) {
          notify(t('badges.unlocked', { name: t(badgeLabelKey(badge), { target: badge.target }) }), 'success');
        }
      } catch {
        // Optional notice: if it fails, the next completion tries again.
      }
    };

    const onCompleted = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), REFRESH_DELAY_MS);
    };
    window.addEventListener(TASK_COMPLETED_EVENT, onCompleted);
    return () => {
      cancelled = true;
      window.removeEventListener(TASK_COMPLETED_EVENT, onCompleted);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [userId, notify, t]);

  return null;
}
