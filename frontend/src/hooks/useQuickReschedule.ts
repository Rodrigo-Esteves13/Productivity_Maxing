import { useState, useCallback } from 'react';
import { updateTask } from '../api/tasksService';
import { syncTaskToCalendar } from '../api/calendarService';
import type { Task } from '../types/models';
import { useFeedback } from '../context/useFeedback';
import { translateNow } from '../i18n/translate';
import { tomorrowForTask } from '../lib/weekDates';

interface UseQuickRescheduleReturn {
  reschedulingId: string | null;
  rescheduleToTomorrow: (e: React.MouseEvent | null, task: Task) => Promise<void>;
}

export function useQuickReschedule(
  onSuccess: (updatedTask: Task) => void
): UseQuickRescheduleReturn {
  const { notify } = useFeedback();
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);

  const rescheduleToTomorrow = useCallback(
    async (e: React.MouseEvent | null, task: Task) => {
      // UI safety: prevents clicking the button from triggering the "open modal" of
      // the whole row (null = came from a swipe on the card, not from a click).
      e?.stopPropagation();

      if (reschedulingId) return; // Previne duplo clique

      setReschedulingId(task.id);
      
      try {
        // Without time stays without time (UTC midnight), with time keeps the time (B-09).
        const tomorrow = tomorrowForTask(new Date(task.date));

        // Uses the PATCH endpoint you already validated as safe against IDOR
        const updated = await updateTask(task.id, { date: tomorrow.toISOString() });

        // Bug fix: quick reschedule (+1 Day) was skipping the sync step the normal
        // TaskEditForm does (see applyCalendarSync in useTasksPage.ts) - so the task
        // moved a day in the app but the Google Calendar event stayed on the old
        // date. If the task already has a linked event, we resend the upsert to drag
        // the new date to Calendar too. Silent failure on purpose, as in
        // applyCalendarSync: if Google fails, the task itself has already been saved
        // successfully, and CalendarSyncButton remains available to try syncing again
        // by hand.
        let finalTask = updated;
        if (updated.googleCalendarEventId) {
          try {
            const { googleCalendarEventId } = await syncTaskToCalendar(updated.id);
            finalTask = { ...updated, googleCalendarEventId };
          } catch (syncError: unknown) {
            console.error('Error re-syncing task with Google Calendar:', syncError);
          }
        }

        // Updates the UI optimistically through the parent callback (Dashboard/TasksPage)
        onSuccess(finalTask);
      } catch (error: unknown) {
        console.error('Error rescheduling task:', error);
        // In an ideal scenario, you would wire this to your Toast notification system
        notify(translateNow('hook.couldNotRescheduleTheTask'), 'error');
      } finally {
        setReschedulingId(null);
      }
    },
    [reschedulingId, onSuccess, notify]
  );

  return { rescheduleToTomorrow, reschedulingId };
}