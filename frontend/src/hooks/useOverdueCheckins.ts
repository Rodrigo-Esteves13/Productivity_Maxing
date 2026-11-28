import { useCallback, useEffect, useState } from 'react';
import { getOverdueCheckins, confirmOverdueTask, type OverdueAnswer } from '../api/tasksService';
import type { Task } from '../types/models';
import { todayKey } from '../lib/dateKey';
import { readOverdueCheckDay, writeOverdueCheckDay } from '../lib/overdueCheckKey';
import { askIfFinishedOnTime } from '../lib/onTimeQuestion';

// The backend always decides which tasks are still to be confirmed
// (lastOverdueCheckAt). The day mark in localStorage (per user) only avoids
// requesting again after the queue has been answered or postponed today. It
// is only saved at that moment: before, it was saved as soon as the response
// arrived (even with the request cancelled by switching page) and the rest
// of the queue disappeared until the next day.

interface UseOverdueCheckinsReturn {
  pendingTasks: Task[];
  currentTask: Task | null;
  isAnswering: boolean;
  // true when the last response failed (offline, server error).
  hasError: boolean;
  answer: (response: OverdueAnswer) => Promise<void>;
  // "Perguntar mais tarde": closes the queue for today in this browser. The
  // tasks remain unanswered in the backend and come back tomorrow.
  dismiss: () => void;
}

export function useOverdueCheckins(userId: string | null | undefined): UseOverdueCheckinsReturn {
  const [pendingTasks, setPendingTasks] = useState<Task[]>([]);
  const [isAnswering, setIsAnswering] = useState(false);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    if (!userId) {
      setPendingTasks([]);
      return;
    }
    if (readOverdueCheckDay(userId) === todayKey()) return;

    let cancelled = false;
    getOverdueCheckins()
      .then((tasks) => {
        if (cancelled) return;
        setPendingTasks(tasks);
        // Nothing to ask: not worth requesting again today.
        if (tasks.length === 0) writeOverdueCheckDay(userId, todayKey());
      })
      .catch((error: unknown) => {
        // Failing here must never stop the rest of the app from working - tries again
        // on the next page.
        console.error('Failed to load overdue check-ins:', error);
      });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const answer = useCallback(
    async (response: OverdueAnswer) => {
      const current = pendingTasks[0];
      if (!current || isAnswering) return;

      setIsAnswering(true);
      try {
        await confirmOverdueTask(current.id, response);
        setHasError(false);
        // "Ja esta feita" on an overdue task: it may have been on time (only not
        // marked).
        if (response.isCompleted) askIfFinishedOnTime([current]);
        const rest = pendingTasks.slice(1);
        setPendingTasks(rest);
        if (rest.length === 0 && userId) writeOverdueCheckDay(userId, todayKey());
      } catch (error: unknown) {
        console.error('Failed to confirm overdue task:', error);
        // We keep the task in the queue and show the error in the modal (with the
        // "Perguntar mais tarde" option so one does not get stuck).
        setHasError(true);
      } finally {
        setIsAnswering(false);
      }
    },
    [pendingTasks, isAnswering, userId],
  );

  const dismiss = useCallback(() => {
    setPendingTasks([]);
    setHasError(false);
    if (userId) writeOverdueCheckDay(userId, todayKey());
  }, [userId]);

  return {
    pendingTasks,
    currentTask: pendingTasks[0] ?? null,
    isAnswering,
    hasError,
    answer,
    dismiss,
  };
}
