import { Link } from 'react-router-dom';
import { useStudyPlan } from '../../hooks/useStudyPlan';
import { AlertTriangleIcon, ClockIcon } from '../UI/Icons';
import { formatDuration } from '../../lib/timeFormat';
import { BANNER_BY_STATUS } from '../Study/plan/planCopy';
import ProgressBar from '../UI/ProgressBar';
import { CardHeading } from '../UI/DashboardCard';
import { useI18n } from '../../i18n/useI18n';

const WINDOW_DAYS = 7;

// Summary of the study plan on the Dashboard: says, at a glance, whether the load
// of the next 7 days fits in free time (classes, work, commutes and
// sleep hours already subtracted) or whether overtime is needed. The detail per
// day and per task lives on the Schedule page.
export default function StudyCapacityCard() {
  const { t } = useI18n();
  const { plan, isLoading, error } = useStudyPlan(WINDOW_DAYS);

  // With no data (loading, error or nothing to do) the card takes no
  // space: a gap in the layout is worse than showing nothing.
  if (isLoading || error || !plan || plan.summary.status === 'no_work') return null;

  const { summary, dailyLimitMinutes } = plan;
  const copy = BANNER_BY_STATUS[summary.status];
  const needsAttention = summary.status === 'overtime' || summary.status === 'short';
  const Icon = needsAttention ? AlertTriangleIcon : ClockIcon;
  const fillPct = Math.min(
    100,
    Math.round((summary.plannedMinutes / Math.max(1, summary.neededMinutes)) * 100),
  );

  return (
    <div className={`border rounded-xl p-4 shadow-xl bg-neutral-900/50 ${copy.containerClass}`}>
      <CardHeading className="mb-2">
        <Icon className="shrink-0" />
        {t('ui.studyCapacityNextDays', { days: WINDOW_DAYS })}
      </CardHeading>
      <p className={`text-lg font-semibold ${copy.titleClass}`}>{copy.title}</p>
      <p className="text-sm text-neutral-300 mt-1">
        {copy.body({
          neededMinutes: summary.neededMinutes,
          overtimeMinutes: summary.overtimeMinutes,
          shortfallMinutes: summary.shortfallMinutes,
          dailyLimitMinutes,
        })}
      </p>
      <ProgressBar
        className="mt-3"
        percent={fillPct}
        fillClassName={needsAttention ? 'bg-amber-500' : 'bg-violet-500'}
        label={t('ui.shareOfNeededStudyTime')}
      />
      <p className="text-xs text-neutral-500 mt-2">
        {t('ui.ofScheduled', { plannedMinutes: formatDuration(summary.plannedMinutes), neededMinutes: formatDuration(summary.neededMinutes) })}</p>
      <Link
        to="/schedule"
        className="pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center inline-block text-xs text-violet-400 hover:text-violet-300 underline decoration-dotted mt-2"
      >
        {t('ui.openStudyPlan')}
      </Link>
    </div>
  );
}
