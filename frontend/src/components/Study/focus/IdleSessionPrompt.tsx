import { useActiveStudySession } from '../../../context/useActiveStudySession';
import { useIdleSession } from '../../../hooks/useIdleSession';
import { useStopSession } from '../../../hooks/useStopSession';
import Button from '../../UI/Button';
import { useI18n } from '../../../i18n/useI18n';

function clock(ms: number, lang: string): string {
  return new Date(ms).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' });
}

// "Are you still studying?" after a long time without touching the app. Never
// stops on its own: the person decides whether to continue or cut the session at the
// time of the last activity (idle time does not go into the forecasts).
export default function IdleSessionPrompt() {
  const { t, lang } = useI18n();
  const { activeSession, isSubmitting } = useActiveStudySession();
  const { idleSince, stillHere } = useIdleSession();
  const { stopSession } = useStopSession();

  if (!activeSession || idleSince === null) return null;

  // Can only be cut back there if the last activity was after the session started.
  const canCutAtLastActivity = idleSince > new Date(activeSession.startedAt).getTime();

  return (
    <div role="alertdialog" aria-label={t('ui.stillStudying')} className="rounded-xl border border-amber-700/60 bg-neutral-900/95 p-4 shadow-lg backdrop-blur-sm">
      <p className="text-sm font-medium text-white">{t('ui.stillStudying')}</p>
      <p className="mt-1 text-xs text-neutral-400">{t('ui.noActivitySince', { idleSince: clock(idleSince, lang) })}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" onClick={stillHere}>
          {t('ui.iMStillHere')}
        </Button>
        {canCutAtLastActivity && (
          <Button
            variant="secondary"
            size="sm"
            disabled={isSubmitting}
            onClick={() => void stopSession({ endedAt: new Date(idleSince).toISOString() })}
          >
            {t('ui.stopAt', { idleSince: clock(idleSince, lang) })}</Button>
        )}
        <Button variant="secondary" size="sm" disabled={isSubmitting} onClick={() => void stopSession()}>
          {t('ui.stopNow')}
        </Button>
      </div>
    </div>
  );
}
