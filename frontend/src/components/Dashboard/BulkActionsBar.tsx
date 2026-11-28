import { useState } from 'react';
import Select from '../UI/Select';
import Button from '../UI/Button';
import { EFFORTS } from '../../lib/taskReadiness';
import type { Effort } from '../../types/models';
import { useEnumLabel } from '../../hooks/useEnumLabel';
import { CalendarIcon, CheckIcon, TrashIcon } from '../UI/Icons';
import { useFeedback } from '../../context/useFeedback';
import { useI18n } from '../../i18n/useI18n';
import { fillNodes } from '../../i18n/fillNodes';
import { todayKey, toDateKey } from '../../lib/dateKey';
import { addUtcDays, todayUtcAnchored } from '../../lib/weekDates';
import { TASK_UNDO_MAX } from '../../lib/batch';

interface BulkActionsBarProps {
  selectedCount: number;
  onMarkDone: () => Promise<void>;
  // Receives the day ("YYYY-MM-DD") and returns how many tasks changed date.
  onReschedule: (dateKey: string) => Promise<number>;
  // Sets (or clears, with null) the effort of the selected ones; returns how many changed.
  onSetEffort: (effort: Effort | null) => Promise<number>;
  // removeFromCalendar: true when the user agreed to also remove the linked
  // events in Google Calendar.
  onDelete: (removeFromCalendar: boolean) => Promise<void>;
  onClear: () => void;
  // How many of the selected ones are synced with Google Calendar.
  syncedCount?: number;
}

// Shows up in place of nothing whenever at least one task is checked in
// TasksTable (desktop rows or mobile cards). Kept to the two actions
// that are actually useful in bulk - marking several tasks done at once
// and deleting several at once - rather than trying to bulk-edit every
// field, which would need its own modal and isn't a real use case.
// "Move to" (today, tomorrow or a day) joins those two: it is the real case
// of several overdue tasks that only need a new date.
// Value of the option that clears the effort (the select only works with strings).
const CLEAR_EFFORT = 'CLEAR';

// Up to TASK_UNDO_MAX there is "Undo"; above that it warns there is no way back.
function deleteMessageKey(count: number): string {
  if (count > TASK_UNDO_MAX) return 'ui.deleteSelectedTasksMany';
  return count === 1 ? 'ux4global.tasks.confirmOne' : 'ux4global.tasks.confirmMany';
}

const MOVE_BUTTON_CLASS =
  'pointer-coarse:min-h-11 rounded-md border border-violet-800/60 px-2.5 py-1 text-sm text-violet-200 hover:bg-violet-900/40 transition-colors disabled:opacity-50';

export default function BulkActionsBar({
  selectedCount,
  onMarkDone,
  onReschedule,
  onSetEffort,
  onDelete,
  onClear,
  syncedCount = 0,
}: BulkActionsBarProps) {
  const { t } = useI18n();
  const { confirm, notify } = useFeedback();
  const enumLabel = useEnumLabel();
  const [isMarkingDone, setIsMarkingDone] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isRescheduling, setIsRescheduling] = useState(false);
  const [isSettingEffort, setIsSettingEffort] = useState(false);

  if (selectedCount === 0) return null;
  const isBusy = isMarkingDone || isDeleting || isRescheduling || isSettingEffort;

  const handleReschedule = async (dateKey: string) => {
    setIsRescheduling(true);
    try {
      const count = await onReschedule(dateKey);
      notify(t(count === 1 ? 'bulkMove.doneOne' : 'bulkMove.doneMany', { count }), 'success');
    } catch {
      notify(t('bulkMove.failed'), 'error');
    } finally {
      setIsRescheduling(false);
    }
  };

  const handleSetEffort = async (value: string) => {
    if (!value) return;
    setIsSettingEffort(true);
    try {
      const count = await onSetEffort(value === CLEAR_EFFORT ? null : (value as Effort));
      notify(t(count === 1 ? 'bulkEffort.doneOne' : 'bulkEffort.doneMany', { count }), 'success');
    } catch {
      notify(t('bulkEffort.failed'), 'error');
    } finally {
      setIsSettingEffort(false);
    }
  };

  const handleMarkDone = async () => {
    setIsMarkingDone(true);
    try {
      await onMarkDone();
    } catch {
      notify(t('bulkActions.markDoneFailed'), 'error');
    } finally {
      setIsMarkingDone(false);
    }
  };

  const handleDelete = async () => {
    const confirmed = await confirm({
      title: t('ui.deleteTasks'),
      message: t(deleteMessageKey(selectedCount), { count: selectedCount }),
      confirmLabel: t('common.delete'),
      tone: 'danger',
    });
    if (!confirmed) return;
    // Same behavior as individual delete: only asks if there are
    // linked events, and "remove" is the default answer.
    const removeFromCalendar =
      syncedCount > 0 &&
      (await confirm({
        title: t('hook.googleCalendar'),
        message: t('bulkActions.removeEventsMessage', { count: syncedCount }),
        confirmLabel: t('hook.removeEvent'),
        cancelLabel: t('hook.keepEvent'),
      }));
    setIsDeleting(true);
    try {
      await onDelete(removeFromCalendar);
    } catch {
      notify(t('bulkActions.deleteFailed'), 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    // Pinned to the bottom of the screen (above the iPhone safe area). It comes after the
    // table, so it stays visible while scrolling the list and the end of the
    // page is never covered; with no selection it takes no space at all.
    <div className="print-hide motion-toast sticky bottom-[calc(1rem+env(safe-area-inset-bottom))] z-20 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-violet-800/50 bg-neutral-900/95 px-4 py-3 shadow-lg backdrop-blur">
      <p className="text-sm text-neutral-200">
        {fillNodes(t('ui.selectedCount'), {
          count: <span className="font-semibold tabular-nums text-white">{selectedCount}</span>,
        })}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1 text-xs text-neutral-400">
          <CalendarIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {t('bulkMove.label')}
        </span>
        <button
          type="button"
          onClick={() => handleReschedule(todayKey())}
          disabled={isBusy}
          className={MOVE_BUTTON_CLASS}
        >
          {t('bulkMove.today')}
        </button>
        <button
          type="button"
          onClick={() => handleReschedule(toDateKey(addUtcDays(todayUtcAnchored(), 1)))}
          disabled={isBusy}
          className={MOVE_BUTTON_CLASS}
        >
          {t('bulkMove.tomorrow')}
        </button>
        <input
          type="date"
          value=""
          aria-label={t('bulkMove.pickDate')}
          disabled={isBusy}
          onChange={(e) => {
            if (e.target.value) void handleReschedule(e.target.value);
          }}
          className="pointer-coarse:min-h-11 rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-sm text-neutral-200 focus:outline-none focus:ring-2 focus:ring-violet-600/50 disabled:opacity-50"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value=""
          aria-label={t('bulkEffort.label')}
          disabled={isBusy}
          onChange={(e) => void handleSetEffort(e.target.value)}
          className="py-1 text-sm"
        >
          <option value="">{t('bulkEffort.label')}</option>
          {EFFORTS.map((effort) => (
            <option key={effort} value={effort}>
              {enumLabel(effort)}
            </option>
          ))}
          <option value={CLEAR_EFFORT}>{t('bulkEffort.clear')}</option>
        </Select>
      </div>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={handleMarkDone}
          disabled={isBusy}
          className="flex items-center gap-1.5"
        >
          <CheckIcon />
          {isMarkingDone ? t('ui.marking') : t('ui.markAsDone')}
        </Button>
        <Button
          type="button"
          variant="danger"
          size="sm"
          onClick={handleDelete}
          disabled={isBusy}
          className="flex items-center gap-1.5"
        >
          <TrashIcon />
          {isDeleting ? t('ui.deleting') : t('common.delete')}
        </Button>
        <button
          type="button"
          onClick={onClear}
          disabled={isBusy}
          className="pointer-coarse:min-h-11 px-3 py-1.5 text-sm text-neutral-400 hover:text-neutral-200 disabled:opacity-50"
        >
          {t('ui.clear')}
        </button>
      </div>
    </div>
  );
}
