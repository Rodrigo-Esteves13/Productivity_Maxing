import { Link } from 'react-router-dom';
import { TrendingUpIcon } from '../UI/Icons';
import DashboardCard, { CardHeading } from '../UI/DashboardCard';
import ColorDot from '../UI/ColorDot';
import ProgressBar from '../UI/ProgressBar';
import ErrorState from '../UI/ErrorState';
import { formatNumber } from '../../lib/ratings';
import BackfillStudyTime from './BackfillStudyTime';
import { useGradeProjection } from '../../hooks/useGradeProjection';
import { formatDayLabel, formatDuration } from '../../lib/timeFormat';
import type { GradeProjection, GradeProjectionTask } from '../../types/models';
import { useI18n } from '../../i18n/useI18n';
import { translateNow } from '../../i18n/translate';
import { detectLanguage } from '../../i18n/storage';

const MAX_TASKS_SHOWN = 4;
const GRADE_FRACTION_DIGITS = 1;
// Beyond this point more data barely moves the result: stop insisting.
const ENOUGH_SAMPLES_TO_STOP_ASKING = 20;

// Honest message when there is no projection: no made-up number is shown.
function noProjectionMessage(projection: GradeProjection): string {
  if (projection.status === 'no_clear_link') {
    return translateNow('ui.projectionNoClearLink');
  }
  return translateNow('ui.projectionNeedsSamples', { needed: projection.minSamplesNeeded, have: projection.trainingSamples });
}

function basisText(task: GradeProjectionTask): string {
  return translateNow(task.basis === 'course' ? 'ui.projectionBasisCourse' : 'ui.projectionBasisAll', { count: task.sampleSize });
}

// Only mentions the target when the projection is below it: says how much study is missing.
function targetAdvice(task: GradeProjectionTask): string | null {
  if (task.targetGrade === null || task.projectedGrade === null) return null;
  if (task.projectedGrade >= task.targetGrade) return null;
  if (task.minutesForTarget === null) {
    return translateNow('ui.projectionNoRealisticStudy', { grade: gradeText(task.targetGrade) });
  }
  const extra = task.minutesForTarget - task.minutesBasis;
  if (extra <= 0) return null;
  return translateNow('ui.projectionToReach', { grade: gradeText(task.targetGrade), total: formatDuration(task.minutesForTarget), extra: formatDuration(extra) });
}

function gradeText(value: number): string {
  return formatNumber(value, detectLanguage(), GRADE_FRACTION_DIGITS);
}

function TaskLine({ task }: { task: GradeProjectionTask }) {
  const { t } = useI18n();
  const hasProjection = task.projectedGrade !== null && task.rangeGrade !== null;
  const belowTarget =
    hasProjection && task.targetGrade !== null && task.projectedGrade! < task.targetGrade;

  return (
    <li>
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 text-sm text-neutral-200">
          <ColorDot size="xs" color={task.areaColorHex} />
          <span className="truncate" title={task.title}>{task.title}</span>
        </p>
        <p className="shrink-0 text-xs text-neutral-500">{formatDayLabel(task.deadline)}</p>
      </div>

      {hasProjection ? (
        <>
          <p className="mt-0.5 pl-4 text-sm text-white">
            ~{gradeText(task.projectedGrade!)}
            <span className="text-xs text-neutral-500">
              {t('ui.likelyToOfWithOf', { low: gradeText(task.rangeGrade!.low), high: gradeText(task.rangeGrade!.high), gradeMax: task.gradeMax, minutesBasis: formatDuration(task.minutesBasis) })}</span>
          </p>
          {task.gainPerExtraHour !== null && task.gainPerExtraHour > 0 && (
            <p className={`mt-0.5 pl-4 text-xs ${belowTarget ? 'text-amber-400' : 'text-violet-300'}`}>
              {belowTarget && task.targetGrade !== null && `${t('ui.belowYourTarget', { grade: gradeText(task.targetGrade) })} `}
              {t('ui.eachExtraHourAdds', { points: gradeText(task.gainPerExtraHour) })}
            </p>
          )}
          {targetAdvice(task) && <p className="mt-0.5 pl-4 text-xs text-amber-300">{targetAdvice(task)}</p>}
          <p className="mt-0.5 pl-4 text-[11px] text-neutral-500">{basisText(task)}</p>
        </>
      ) : (
        <p className="mt-0.5 pl-4 text-xs text-neutral-500">
          {task.reason === 'no_clear_link' ? t('ui.noClearLinkBetweenStudy') : t('ui.notEnoughGradedHistoryYet')}
        </p>
      )}
    </li>
  );
}

// Predicted grade for the next assessments based on how study time
// related to the grades in the ones you already did. Only shows a number
// when that relationship exists in your data.
export default function GradeProjectionCard() {
  const { t } = useI18n();
  const { projection, isLoading, error, reload } = useGradeProjection();

  // Network error: the card does not disappear silently, it shows "Try again".
  if (error && !projection) {
    return (
      <DashboardCard>
        <CardHeading className="mb-3">
          <TrendingUpIcon className="shrink-0" />
          {t('ui.gradeProjection')}
        </CardHeading>
        <ErrorState message={t('ux4areas.projectionLoadError')} onRetry={reload} />
      </DashboardCard>
    );
  }
  if (isLoading || !projection || projection.status === 'nothing_pending') return null;

  const shown = projection.tasks.slice(0, MAX_TASKS_SHOWN);
  const hidden = projection.tasks.length - shown.length;
  const { backfillCandidates } = projection;
  const shouldAskForHistory =
    backfillCandidates.length > 0 && projection.trainingSamples < ENOUGH_SAMPLES_TO_STOP_ASKING;
  const isReady = projection.status === 'ready';

  return (
    <DashboardCard>
      <CardHeading className="mb-3">
        <TrendingUpIcon className="shrink-0" />
        {t('ui.gradeProjection')}
      </CardHeading>

      {projection.status === 'ready' ? (
        <>
          <ul className="space-y-3">
            {shown.map((task) => (
              <TaskLine key={task.taskId} task={task} />
            ))}
          </ul>
          {hidden > 0 && <p className="mt-3 text-xs text-neutral-500">{t('ui.andMoreGradedTasks', { hidden: hidden })}</p>}
          <p className="mt-3 text-[11px] text-neutral-500">
            {t('ui.anEstimateFromYourOwn')}
          </p>
        </>
      ) : (
        <>
          <p className="text-sm text-neutral-400">{noProjectionMessage(projection)}</p>
          {/* How much is missing, instead of just "not yet": each assessed task with
              logged study brings the first forecast closer. */}
          {projection.status === 'not_enough_data' && (
            <div className="mt-3 space-y-1.5">
              <ProgressBar
                percent={(projection.trainingSamples / projection.minSamplesNeeded) * 100}
                label={t('ui.projectionProgress', { have: projection.trainingSamples, needed: projection.minSamplesNeeded })}
              />
              <p className="text-xs text-neutral-500">{t('ui.projectionAreaStudyCounts')}</p>
            </div>
          )}
        </>
      )}

      {shouldAskForHistory && (
        <details className="mt-3 rounded-lg border border-neutral-800 p-3" open={!isReady}>
          <summary className="pointer-coarse:py-3.5 cursor-pointer text-xs font-medium text-violet-300">
            {isReady
              ? t('ui.makeItMoreAccurateAdd')
              : t('ui.unlockThisNowHowLong')}
          </summary>
          <div className="mt-3">
            <BackfillStudyTime candidates={backfillCandidates} onSaved={reload} />
          </div>
        </details>
      )}

      <Link
        to="/schedule"
        className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center mt-3 inline-block text-xs text-violet-400 underline decoration-dotted hover:text-violet-300"
      >
        {t('ui.openStudyPlan')}
      </Link>
    </DashboardCard>
  );
}
