import { useCallback } from 'react';
import { syncTaskToCalendar, unsyncTaskFromCalendar } from '../api/calendarService';
import { useFeedback } from '../context/useFeedback';
import { translateNow } from '../i18n/translate';
import type { Task } from '../types/models';

// Applies the result of the "Add to Google Calendar" checkbox after creating
// or updating a task. Never throws: if the Google call fails, the
// task itself has already been saved successfully; failing here only means the
// event was not created/removed, and the Dashboard sync button
// (CalendarSyncButton) is always available to try again.
export function useTaskCalendarSync() {
  const { notify } = useFeedback();

  const applyCalendarSync = useCallback(
    async (task: Task, syncToCalendar: boolean): Promise<Task> => {
      try {
        if (syncToCalendar) {
          const { googleCalendarEventId } = await syncTaskToCalendar(task.id);
          return { ...task, googleCalendarEventId };
        }
        if (task.googleCalendarEventId) {
          await unsyncTaskFromCalendar(task.id);
          return { ...task, googleCalendarEventId: null };
        }
      } catch {
        // The task was saved; warns that only the Calendar failed (U-A07).
        notify(translateNow('ux4tasks.calendarSyncFailed', { title: task.title }), 'info');
      }
      return task;
    },
    [notify],
  );

  return { applyCalendarSync };
}
