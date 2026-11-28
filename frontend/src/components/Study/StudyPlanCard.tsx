import { useStudyPlan } from '../../hooks/useStudyPlan';
import * as bus from '../../lib/bus';
import LinesSkeleton from '../UI/LinesSkeleton';
import ErrorState from '../UI/ErrorState';
import EmptyState from '../UI/EmptyState';
import CapacityBanner from './plan/CapacityBanner';
import DailyLimitControl from './plan/DailyLimitControl';
import PlanTaskList from './plan/PlanTaskList';
import PlanDayList from './plan/PlanDayList';
import { useI18n } from '../../i18n/useI18n';
import Card from '../UI/Card';

const PLAN_WINDOW_DAYS = 7;

interface StudyPlanCardProps {
  /** Changes when the schedule changes: the plan is rebuilt without going back to the skeleton. */
  refreshKey?: number;
}

export default function StudyPlanCard({ refreshKey }: StudyPlanCardProps) {
  const { t } = useI18n();
  const { plan, isLoading, error, refetch, setDailyLimit } = useStudyPlan(PLAN_WINDOW_DAYS, refreshKey);

  // Changing an estimate or the daily limit changes the study blocks, and
  // therefore what Google Calendar should show.
  const handleEstimateSaved = () => {
    void refetch();
    bus.emit('calendar:syncReview', { force: false });
  };
  const handleLimitChange = async (minutes: number) => {
    await setDailyLimit(minutes);
    bus.emit('calendar:syncReview', { force: false });
  };

  return (
    <Card>
      <h2 className="text-lg font-semibold text-white mb-1">{t('ui.suggestedStudyPlan')}</h2>
      <p className="text-sm text-neutral-400 mb-4">
        {t('ui.nextDaysFittedAroundClasses', { planWindowDays: PLAN_WINDOW_DAYS })}</p>

      {isLoading && <LinesSkeleton lines={4} />}
      {!isLoading && error && <ErrorState message={error} onRetry={() => void refetch()} />}

      {!isLoading && !error && plan && (
        <>
          <CapacityBanner plan={plan} />
          <DailyLimitControl
            key={plan.dailyLimitMinutes}
            value={plan.dailyLimitMinutes}
            onCommit={handleLimitChange}
          />
          <PlanTaskList
            tasks={plan.tasks}
            calibrationFactor={plan.summary.calibrationFactor}
            onEstimateSaved={handleEstimateSaved}
          />
          {plan.suggestions.length > 0 ? (
            <PlanDayList
              suggestions={plan.suggestions}
              days={plan.days}
              dailyLimitMinutes={plan.dailyLimitMinutes}
            />
          ) : (
            <EmptyState variant="inline" message={t('ui.noStudyBlocksToSuggest')} />
          )}
        </>
      )}
    </Card>
  );
}
