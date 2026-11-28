import { useCallback } from 'react';
import { useActiveStudySession } from '../context/useActiveStudySession';
import { bulkUpdateTaskStatus } from '../api/tasksService';
import type { StopStudySessionInput } from '../api/studySessionsService';
import { celebrateCompletion } from '../lib/completionFeedback';
import { useFeedback } from '../context/useFeedback';
import { translateNow } from '../i18n/translate';

// Stop the active session and, if requested, mark the task as completed. Used by
// the Focus widget, focus mode and the end-of-block prompt, so none of them
// repeats the "stop and then close the task" logic.
export function useStopSession() {
  const { activeSession, stop } = useActiveStudySession();
  const { notify } = useFeedback();

  const stopSession = useCallback(
    async (options: StopStudySessionInput = {}, markTaskDone = false, skipFocusPrompt = false): Promise<boolean> => {
      const taskId = activeSession?.taskId ?? null;
      const stopped = await stop(options, skipFocusPrompt);
      if (!stopped) return false;
      if (markTaskDone && taskId) {
        try {
          await bulkUpdateTaskStatus([taskId], 'COMPLETED');
          celebrateCompletion();
        } catch {
          // The session has already been saved; only the task was not marked. The person
          // can mark it in Tasks, not worth undoing the session for this, but they must
          // know the task stayed open.
          notify(translateNow('ui.couldNotMarkTaskDone'), 'error');
        }
      }
      return true;
    },
    [activeSession, stop, notify],
  );

  return { stopSession };
}
