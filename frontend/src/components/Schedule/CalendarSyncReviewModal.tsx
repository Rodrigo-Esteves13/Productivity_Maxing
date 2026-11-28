import Modal from '../UI/Modal';
import ActionButton from '../UI/ActionButton';
import { useAuth } from '../../context/useAuth';
import { useCalendarSyncReview } from '../../hooks/useCalendarSyncReview';
import { formatClock, formatDayLabel } from '../../lib/timeFormat';
import type { SchedulePreview, SyncAction } from '../../api/calendarService';
import { useI18n } from '../../i18n/useI18n';

const ACTION_LABEL: Record<SyncAction, string> = {
  create: 'Add',
  update: 'Update',
  remove: 'Remove',
};

const ACTION_CLASS: Record<SyncAction, string> = {
  create: 'text-sky-400',
  update: 'text-amber-400',
  remove: 'text-red-400',
};

function Summary({ preview }: { preview: SchedulePreview }) {
  const { t } = useI18n();
  // By order of occurrence (day and time), not the order the server computed them.
  const sortedItems = [...preview.items].sort(
    (a, b) => a.date.localeCompare(b.date) || a.startMinutes - b.startMinutes,
  );
  const hasChanges = preview.create + preview.update + preview.remove > 0;
  if (!hasChanges) {
    return <p className="text-sm text-neutral-300">{t('ui.yourGoogleCalendarIsAlready')}</p>;
  }
  return (
    <>
      <p className="text-sm text-neutral-300 mb-3">
        {t('ui.scheduleChangedUpdateCalendar', { days: preview.days })}
        <span className="block text-xs text-neutral-500 mt-1">
          {t('ui.onlyEventsThisAppCreated')}
        </span>
      </p>
      <p className="text-sm mb-3">
        <span className="text-sky-400">{t('ui.toAdd', { create: preview.create })}</span>
        {' · '}
        <span className="text-amber-400">{t('ui.toUpdate', { update: preview.update })}</span>
        {' · '}
        <span className="text-red-400">{t('ui.toRemove', { remove: preview.remove })}</span>
      </p>
      <ul className="space-y-1 max-h-56 overflow-y-auto rounded-lg bg-neutral-800/40 p-2">
        {sortedItems.map((item, index) => (
          <li key={`${item.action}-${item.date}-${item.startMinutes}-${index}`} className="flex gap-2 text-xs">
            <span className={`w-14 shrink-0 font-medium ${ACTION_CLASS[item.action]}`}>
              {ACTION_LABEL[item.action]}
            </span>
            <span title={item.title} className="text-neutral-200 truncate">{item.title}</span>
            <span className="ml-auto shrink-0 text-neutral-500">
              {formatDayLabel(item.date)} {formatClock(item.startMinutes)}-{formatClock(item.endMinutes)}
            </span>
          </li>
        ))}
        {preview.hiddenCount > 0 && (
          <li className="text-xs text-neutral-500 px-1">{t('ui.andMore', { hiddenCount: preview.hiddenCount })}</li>
        )}
      </ul>
      {!preview.withinLimit && (
        <p className="text-xs text-amber-400 mt-2">
          {t('ui.thatIsTooManyChanges')}
        </p>
      )}
    </>
  );
}

// Mounted once in the app (AppRouter): opens on its own when something the
// calendar should reflect changed, and asks Confirm or Deny. Unlike
// a "Check changes" + "Sync now" button, it does not depend on the person remembering.
export default function CalendarSyncReviewModal() {
  const { isAuthenticated } = useAuth();
  // Only mounts the hook with a session: it requests GET /calendar/status on mount, and
  // without a session the 401 went through the api/client.ts interceptor, which sends
  // to /login. A visitor on /terms was taken to login. (And the
  // useCalendarStatus cache stayed `false` until reload.)
  return isAuthenticated ? <CalendarSyncReview /> : null;
}

function CalendarSyncReview() {
  const { t } = useI18n();
  const { phase, preview, result, confirm, deny } = useCalendarSyncReview();

  if (phase === 'closed') return null;

  const isBusy = phase === 'syncing';
  const hasChanges = !!preview && preview.create + preview.update + preview.remove > 0;
  const canConfirm = phase === 'review' && hasChanges && !!preview?.withinLimit;

  return (
    <Modal
      isOpen
      // Esc and backdrop click count as Deny, except while writing.
      onClose={() => !isBusy && deny()}
      title={t('ui.updateGoogleCalendar')}
    >
      {phase === 'done' && result ? (
        <>
          <p role="status" className="text-sm text-sky-300">
            {t('ui.syncResultCounts', { created: result.created, updated: result.updated, deleted: result.deleted })}
            {result.failed > 0 && (
              <span className="text-amber-400"> {t('ui.failedMakeAnotherChangeOr', { failed: result.failed })}</span>
            )}
          </p>
          <div className="mt-4 flex justify-end">
            <ActionButton onClick={deny}>{t('ui.close')}</ActionButton>
          </div>
        </>
      ) : phase === 'error' ? (
        <>
          <p role="alert" className="text-sm text-red-300">
            {t('ui.couldNotReachGoogleCalendar')}
          </p>
          <div className="mt-4 flex justify-end">
            <ActionButton onClick={deny}>{t('ui.close')}</ActionButton>
          </div>
        </>
      ) : (
        <>
          {preview && <Summary preview={preview} />}
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={deny}
              disabled={isBusy}
              className="px-4 py-2 text-sm rounded-lg border border-neutral-700 text-neutral-300 hover:text-white disabled:opacity-50 pointer-coarse:min-h-11"
            >
              {hasChanges ? t('ui.deny') : t('ui.close')}
            </button>
            {hasChanges && (
              <ActionButton onClick={() => void confirm()} disabled={!canConfirm || isBusy}>
                {isBusy ? t('ui.syncing') : t('ui.confirm')}
              </ActionButton>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}
