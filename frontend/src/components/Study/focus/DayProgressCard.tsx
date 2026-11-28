import DashboardCard, { CardHeading } from '../../UI/DashboardCard';
import ProgressRing from '../../UI/ProgressRing';
import { useActiveStudySession } from '../../../context/useActiveStudySession';
import { useStudyDataKey } from '../../../hooks/useSessionEndKey';
import { useSessionHistory } from '../../../hooks/useSessionHistory';
import { useLoadOnce } from '../../../hooks/useLoadOnce';
import { useNow } from '../../../hooks/useNow';
import { getStudyStreak } from '../../../api/studySessionsService';
import { formatDuration } from '../../../lib/timeFormat';
import { minutesSince, startOfLocalDay, type SessionSpan } from '../../../lib/studyWindow';
import { useI18n } from '../../../i18n/useI18n';
import DueTodayList from './DueTodayList';
import StreakRestDayButton from '../StreakRestDayButton';

// Sessions that may touch today: last night's ones that went past
// midnight are included, only today's part counts.
const HISTORY_DAYS = 2;

interface DayProgressCardProps {
  // Daily study limit of the plan (null while the plan loads).
  dailyLimitMinutes: number | null;
}

export default function DayProgressCard({ dailyLimitMinutes }: DayProgressCardProps) {
  const { t } = useI18n();
  const { activeSession } = useActiveStudySession();
  // Changes when a session is stopped and when the history (fix, delete,
  // add) or a rest day touches sessions: ring and streak correct.
  const studyKey = useStudyDataKey();
  const { sessions } = useSessionHistory(HISTORY_DAYS, studyKey);
  const { data: streak } = useLoadOnce(getStudyStreak, studyKey);

  // Every minute: with a session running, the ring advances on its own.
  const now = useNow();
  const spans: SessionSpan[] = sessions.map((s) => ({ startedAt: s.startedAt, endedAt: s.endedAt }));
  if (activeSession) spans.push({ startedAt: activeSession.startedAt, endedAt: null });
  const doneMinutes = minutesSince(startOfLocalDay(now), now, spans);

  const hasLimit = dailyLimitMinutes !== null && dailyLimitMinutes > 0;
  const percent = hasLimit ? (doneMinutes / dailyLimitMinutes) * 100 : 0;
  const isOver = hasLimit && doneMinutes > dailyLimitMinutes;

  return (
    <DashboardCard>
      <CardHeading className="mb-3">{t('ui.today')}</CardHeading>
      <div className="flex items-center gap-4">
        <ProgressRing
          percent={percent}
          colorClassName={isOver ? 'text-amber-500' : 'text-violet-500'}
          label={t('ui.studyTimeTodayComparedTo')}
        >
          <span className="text-sm font-semibold text-white">{formatDuration(doneMinutes)}</span>
        </ProgressRing>
        <div className="min-w-0 text-sm">
          {hasLimit ? (
            <p className="text-neutral-300">
              {isOver
                ? t('ui.overYourLimit', { over: formatDuration(doneMinutes - dailyLimitMinutes), limit: formatDuration(dailyLimitMinutes) })
                : t('ui.leftOfYourLimit', { left: formatDuration(dailyLimitMinutes - doneMinutes), limit: formatDuration(dailyLimitMinutes) })}
            </p>
          ) : (
            <p className="text-neutral-400">{t('ui.setADailyLimitIn')}</p>
          )}
          {streak && (
            <p className="mt-1.5 text-xs text-neutral-500">
              {streak.currentStreak > 0
                ? t(streak.atRisk ? 'ui.dayStreakAtRisk' : 'ui.dayStreak', { count: streak.currentStreak })
                : t('ui.noStreakYetASession')}
            </p>
          )}
          {streak && (streak.currentStreak > 0 || streak.restDayToday) && (
            <div className="mt-1.5">
              <StreakRestDayButton refreshKey={studyKey} />
            </div>
          )}
        </div>
      </div>
      <div className="mt-4 border-t border-neutral-800 pt-3">
        <DueTodayList />
      </div>
    </DashboardCard>
  );
}
