import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useActiveStudySession } from '../context/useActiveStudySession';
import { MIN_FOCUS_MINUTES, type TimerPlan } from '../lib/focusTimer';
import { requestNotifyPermission } from '../lib/focusAlerts';
import type { Task } from '../types/models';

// "Just 5 minutes": a short Focus block linked to the task, against the starting
// block. At the end the block prompt offers to continue.
const FIVE_MINUTE_PLAN: TimerPlan = { focusMinutes: MIN_FOCUS_MINUTES, breakMinutes: 0 };
const FOCUS_PATH = '/focus';

export function useStartFiveMinutes() {
  const { activeSession, isSubmitting, start } = useActiveStudySession();
  const navigate = useNavigate();

  const startFiveMinutes = useCallback(
    async (task: Task) => {
      // Request inside the click: that is when the browser allows it.
      void requestNotifyPermission();
      const ok = await start({ taskId: task.id, areaId: task.areaId ?? undefined }, FIVE_MINUTE_PLAN);
      if (ok) navigate(FOCUS_PATH);
    },
    [start, navigate],
  );

  return { startFiveMinutes, canStart: !activeSession && !isSubmitting, minutes: MIN_FOCUS_MINUTES };
}
