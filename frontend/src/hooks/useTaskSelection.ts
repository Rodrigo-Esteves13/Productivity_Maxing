import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { bulkDeleteTasks, bulkRescheduleTasks, bulkSetTaskEffort } from '../api/tasksService';
import { syncTaskToCalendar, unsyncTaskFromCalendar } from '../api/calendarService';
import type { Task } from '../types/models';
import { useCompleteWithUndo } from './useCompleteWithUndo';
import { useUndoableDelete } from './useUndoableDelete';
import { TASK_UNDO_MAX } from '../lib/batch';
import { restoreTasks } from '../lib/restoreTask';
import { applyBulkReschedule } from '../lib/taskReschedule';
import { translateNow } from '../i18n/translate';

const COMPLETED_STATUS = 'COMPLETED';

// Row selection (table or cards) and bulk actions. `resetKey` clears the
// selection when it changes (e.g. filters), because a selection of tasks that
// are no longer visible confuses more than it helps. A task that leaves
// `visibleTasks` (e.g. completed with the "pending" filter) stops counting as selected.
export function useTaskSelection(
  visibleTasks: Task[],
  setTasks: Dispatch<SetStateAction<Task[]>>,
  resetKey: unknown,
) {
  const [pickedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectedIds = useMemo(
    () => new Set(visibleTasks.filter((t) => pickedIds.has(t.id)).map((t) => t.id)),
    [pickedIds, visibleTasks],
  );

  useEffect(() => {
    setSelectedIds(new Set());
  }, [resetKey]);

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      const allSelected = visibleTasks.length > 0 && visibleTasks.every((t) => prev.has(t.id));
      return allSelected ? new Set() : new Set(visibleTasks.map((t) => t.id));
    });
  }, [visibleTasks]);

  // "Select all" of a partial list (cards already drawn): checks the missing
  // ones; if all were already checked, unchecks them.
  const toggleSelectMany = useCallback((ids: string[]) => {
    setSelectedIds((prev) => {
      const allSelected = ids.length > 0 && ids.every((id) => prev.has(id));
      const next = new Set(prev);
      for (const id of ids) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }, []);

  const { completeMany } = useCompleteWithUndo(setTasks);
  const offerUndoDelete = useUndoableDelete();

  const markSelectedDone = useCallback(async () => {
    await completeMany(visibleTasks.filter((t) => selectedIds.has(t.id)));
    setSelectedIds(new Set());
  }, [completeMany, selectedIds, visibleTasks]);

  // Move the selection to a day ("YYYY-MM-DD"). Same local calculation as the
  // backend: only those that move forward count as postponed, completed ones stay.
  // Tasks with a Google Calendar event are re-synced as in "+1
  // Day" (useQuickReschedule); silent failure, the task is already saved.
  const rescheduleSelected = useCallback(
    async (dateKey: string) => {
      const date = new Date(dateKey).toISOString();
      const moved = visibleTasks.filter(
        (t) => selectedIds.has(t.id) && t.progressStatus !== COMPLETED_STATUS,
      );
      if (moved.length === 0) return 0;
      const { count } = await bulkRescheduleTasks(moved.map((t) => t.id), date);
      const movedIds = new Set(moved.map((t) => t.id));
      setTasks((prev) => applyBulkReschedule(prev, movedIds, date));
      setSelectedIds(new Set());
      for (const task of moved.filter((t) => t.googleCalendarEventId)) {
        try {
          await syncTaskToCalendar(task.id);
        } catch (syncError: unknown) {
          console.error('Error re-syncing task with Google Calendar:', syncError);
        }
      }
      return count;
    },
    [selectedIds, setTasks, visibleTasks],
  );

  // "Set effort" of the selection (null clears). Returns how many were changed.
  const setEffortSelected = useCallback(
    async (effort: Task['effort']) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return 0;
      const { count } = await bulkSetTaskEffort(ids, effort);
      const changed = new Set(ids);
      setTasks((prev) => prev.map((t) => (changed.has(t.id) ? { ...t, effort } : t)));
      setSelectedIds(new Set());
      return count;
    },
    [selectedIds, setTasks],
  );

  // How many of the selected ones have a Google Calendar event: the bar only
  // asks "also remove the events?" when there is at least one (like single
  // delete in useTasksPage).
  const selectedSyncedCount = useMemo(
    () => visibleTasks.filter((t) => selectedIds.has(t.id) && t.googleCalendarEventId).length,
    [selectedIds, visibleTasks],
  );

  // removeFromCalendar: first removes the linked events (before the delete,
  // afterwards there is no task for the backend to find the event). A Calendar
  // failure does not block deleting, just like in single delete.
  const deleteSelected = useCallback(async (removeFromCalendar = false) => {
    const ids = Array.from(selectedIds);
    if (removeFromCalendar) {
      const synced = visibleTasks.filter((t) => selectedIds.has(t.id) && t.googleCalendarEventId);
      for (const task of synced) {
        try {
          await unsyncTaskFromCalendar(task.id);
        } catch (unsyncError: unknown) {
          console.error('Error removing task event from Google Calendar:', unsyncError);
        }
      }
    }
    // Saved before deleting: "Undo" recreates with them.
    const removed = visibleTasks.filter((t) => selectedIds.has(t.id));
    await bulkDeleteTasks(ids);
    const deleted = new Set(ids);
    setTasks((prev) => prev.filter((t) => !deleted.has(t.id)));
    setSelectedIds(new Set());
    // Above the limit there is no Undo (the confirmation warns).
    if (ids.length > TASK_UNDO_MAX) return;
    offerUndoDelete({
      message: translateNow(ids.length === 1 ? 'ux4global.tasks.deletedOne' : 'ux4global.tasks.deletedMany', {
        count: ids.length,
      }),
      restore: async () => {
        const { restored, failed } = await restoreTasks(removed);
        setTasks((prev) =>
          [...prev, ...restored].sort(
            (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
          ),
        );
        if (failed > 0) throw new Error('Some tasks could not be restored.');
      },
    });
  }, [selectedIds, setTasks, visibleTasks, offerUndoDelete]);

  return {
    selectedIds,
    toggleSelect,
    toggleSelectAll,
    toggleSelectMany,
    markSelectedDone,
    rescheduleSelected,
    setEffortSelected,
    deleteSelected,
    selectedSyncedCount,
    clearSelection,
  };
}
