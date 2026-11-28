import { useBestTimesHeatmap } from '../../../hooks/useBestTimesHeatmap';
import { useNow } from '../../../hooks/useNow';
import { useStudyDataKey } from '../../../hooks/useSessionEndKey';
import { suggestStudyWindow } from '../../../lib/studyWindow';
import { computeFocusHours, FOCUS_HOURS_RATE_DECIMALS, formatFocusHour } from '../../../lib/focusHours';
import type { DistractionStats } from '../../../api/studySessionsService';
import { useI18n } from '../../../i18n/useI18n';

// The heatmap comes in server hours (UTC); shown in the reader's local time.
function utcHourToLocalLabel(utcHour: number, now: Date, lang: string): string {
  const moment = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), utcHour));
  return moment.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
}

// One line saying whether this is one of your good hours. Only appears with
// enough sessions (see MIN_SESSIONS_FOR_HINT): before that there is no pattern.
interface Props {
  // Shared with the distractions card (a single request). No data: only the heatmap hint.
  distractionStats?: DistractionStats | null;
}

export default function StudyNowHint({ distractionStats = null }: Props) {
  const { t, lang } = useI18n();
  const studyKey = useStudyDataKey();
  const { cells } = useBestTimesHeatmap(studyKey);
  const now = useNow();
  const hint = suggestStudyWindow(cells, now);
  const focus = distractionStats ? computeFocusHours(distractionStats.byHour, now) : null;
  if (!hint && !focus) return null;

  const focusLine = !focus
    ? null
    : focus.nowIsWorst
      ? t('focusHours.worst', { hour: formatFocusHour(focus.worstHour, lang) })
      : t(focus.nowIsBest ? 'focusHours.bestNow' : 'focusHours.best', {
          hour: formatFocusHour(focus.bestHour, lang),
          rate: focus.bestRate.toFixed(FOCUS_HOURS_RATE_DECIMALS),
        });

  return (
    <>
      {hint && (
        <p className="rounded-lg border border-violet-900/50 bg-violet-950/20 px-3 py-2 text-sm text-violet-200">
          {hint.kind === 'now'
            ? t('ui.productiveWindowNow')
            : t('ui.bestWindowLeftToday', { start: utcHourToLocalLabel(hint.startHour, now, lang), end: utcHourToLocalLabel(hint.endHour, now, lang) })}
        </p>
      )}
      {focusLine && (
        <p className="rounded-lg border border-violet-900/50 bg-violet-950/20 px-3 py-2 text-sm text-violet-200">
          {focusLine}
        </p>
      )}
    </>
  );
}
