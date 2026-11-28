import { useCallback, useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as bus from '../lib/bus';
import type { Subtask, Task } from '../types/models';

// The task open in the detail/edit modal and what keeps it equal to the list one.
// `isStale`: the list is still the previous period's, ?open= waits for the new one.
export function useTaskDetail(tasks: Task[], setTasks: Dispatch<SetStateAction<Task[]>>, isStale: boolean) {
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  // Answer to "did you finish on time?" saved: the open detail shows it (the
  // list is handled in usePeriodTasks).
  useEffect(
    () =>
      bus.on('tasks:onTimeSaved', (saved) => {
        setSelectedTask((prev) => (prev?.id === saved.id ? { ...prev, ...saved } : prev));
      }),
    [],
  );

  const handleSelectTask = useCallback((task: Task) => {
    setSelectedTask(task);
    setIsEditing(false);
  }, []);

  const closeDetailModal = useCallback(() => {
    setSelectedTask(null);
    setIsEditing(false);
  }, []);

  const toggleEditing = useCallback(() => setIsEditing((prev) => !prev), []);
  const stopEditing = useCallback(() => setIsEditing(false), []);

  // Lets other parts of the app (the command palette's task search) link
  // straight to a task's detail modal via /tasks?open=<id>, without needing
  // to know anything about how this page renders its list. Waits for
  // `tasks` to be loaded before it can find a match; clears the param once
  // handled so a page refresh or Back doesn't re-open the same modal.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    const openId = searchParams.get('open');
    if (!openId || tasks.length === 0 || isStale) return;

    const match = tasks.find((t) => t.id === openId);
    if (match) {
      handleSelectTask(match);
    }

    const next = new URLSearchParams(searchParams);
    next.delete('open');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, searchParams, isStale]);

  // Complete/undo from the list or the toast: the open detail shows the same
  // state (only these two fields, so as not to overwrite an edit in progress).
  useEffect(() => {
    setSelectedTask((prev) => {
      if (!prev) return prev;
      const match = tasks.find((t) => t.id === prev.id);
      if (!match) return prev;
      if (match.progressStatus === prev.progressStatus && match.completedAt === prev.completedAt) return prev;
      return { ...prev, progressStatus: match.progressStatus, completedAt: match.completedAt };
    });
  }, [tasks]);

  // Checklist changed in the detail: spreads to the list and the open detail
  // (the "2/5" counter on the cards updates without reloading).
  const handleSubtasksChange = useCallback(
    (taskId: string, subtasks: Subtask[]) => {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, subtasks } : t)));
      setSelectedTask((prev) => (prev?.id === taskId ? { ...prev, subtasks } : prev));
    },
    [setTasks],
  );

  // Step promoted to task: goes into the list (the step already left the checklist
  // via the SubtaskChecklist onChange).
  const handleSubtaskConverted = useCallback(
    (created: Task) => {
      setTasks((prev) => (prev.some((t) => t.id === created.id) ? prev : [...prev, created]));
    },
    [setTasks],
  );

  return {
    selectedTask,
    setSelectedTask,
    isEditing,
    setIsEditing,
    handleSelectTask,
    closeDetailModal,
    toggleEditing,
    stopEditing,
    handleSubtasksChange,
    handleSubtaskConverted,
  };
}
