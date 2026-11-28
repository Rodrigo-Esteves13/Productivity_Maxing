import { useCallback, useEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useSearchParams } from 'react-router-dom';
import { createTask, deleteTask, updateTask } from '../api/tasksService';
import { unsyncTaskFromCalendar } from '../api/calendarService';
import { addSubtasksBulk } from '../api/subtasksService';
import type { Task, TaskFormSubmission, TaskTypeOption, TaskWriteInput } from '../types/models';
import { useUndoableDelete } from './useUndoableDelete';
import { useTaskCalendarSync } from './useTaskCalendarSync';
import { restoreTask } from '../lib/restoreTask';
import { useFeedback } from '../context/useFeedback';
import { translateNow } from '../i18n/translate';
import { askIfFinishedOnTime } from '../lib/onTimeQuestion';

// /tasks?new=1 (app icon shortcut) opens the create task form.
const NEW_TASK_PARAM = 'new';

interface TaskCrudOptions {
  setTasks: Dispatch<SetStateAction<Task[]>>;
  taskTypes: TaskTypeOption[];
  selectedTask: Task | null;
  setSelectedTask: Dispatch<SetStateAction<Task | null>>;
  setIsEditing: Dispatch<SetStateAction<boolean>>;
  closeDetailModal: () => void;
}

// Create, edit, delete and duplicate tasks on the Tasks page.
export function useTaskCrud({
  setTasks,
  taskTypes,
  selectedTask,
  setSelectedTask,
  setIsEditing,
  closeDetailModal,
}: TaskCrudOptions) {
  const { notify, confirm } = useFeedback();
  const offerUndoDelete = useUndoableDelete();
  const { applyCalendarSync } = useTaskCalendarSync();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  const openCreateModal = useCallback(() => setIsCreateModalOpen(true), []);
  const closeCreateModal = useCallback(() => setIsCreateModalOpen(false), []);

  const handleCreateTask = useCallback(async (taskData: TaskFormSubmission | TaskWriteInput): Promise<Task> => {
    // syncToCalendar is UI only. The backend (whitelist: true,
    // forbidNonWhitelisted: true) would reject the creation if this field were
    // sent in the Task payload.
    // subtasks is also UI only: it goes afterwards through /subtasks/bulk.
    const { syncToCalendar, subtasks: subtaskTitles, ...taskPayload } = taskData as TaskWriteInput & {
      syncToCalendar?: boolean;
      subtasks?: string[];
    };
    const created = await createTask(taskPayload);
    let createdWithChecklist = created;
    if (subtaskTitles && subtaskTitles.length > 0) {
      try {
        const subtasks = await addSubtasksBulk(created.id, subtaskTitles);
        createdWithChecklist = { ...created, subtasks };
      } catch {
        notify(translateNow('hook.taskCreatedButTheChecklistCould'), 'error');
      }
    }
    const finalTask = await applyCalendarSync(createdWithChecklist, !!syncToCalendar);
    setTasks((prev) =>
      [...prev, finalTask].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
      ),
    );
    setIsCreateModalOpen(false);
    notify(translateNow('quickWins.taskCreated', { title: finalTask.title }), 'success');
    return finalTask;
  }, [applyCalendarSync, notify, setTasks]);

  // App icon shortcut (manifest shortcuts in vite.config.ts):
  // /tasks?new=1 opens the create form right away. It waits for the types (the
  // form picks the type from them) and clears the param like ?open=.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get(NEW_TASK_PARAM) !== '1' || taskTypes.length === 0) return;
    setIsCreateModalOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete(NEW_TASK_PARAM);
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskTypes, searchParams]);

  // Completing a task can create others in the backend (next occurrence of a
  // recurring one, spaced reviews): they come in `spawnedTasks`. Takes them off
  // the task, adds them to the list and notifies. Returns the clean task.
  const absorbSpawnedTasks = useCallback(
    (updated: Task): Task => {
      const { spawnedTasks, ...task } = updated;
      if (spawnedTasks && spawnedTasks.length > 0) {
        setTasks((prev) => {
          const known = new Set(prev.map((t) => t.id));
          return [...prev, ...spawnedTasks.filter((s) => !known.has(s.id))];
        });
        notify(
          spawnedTasks.length === 1
            ? translateNow('hook.tasksSpawnedOne')
            : translateNow('hook.tasksSpawnedMany', { count: spawnedTasks.length }),
          'info',
        );
      }
      return task;
    },
    [notify, setTasks],
  );

  const handleUpdateTask = useCallback(
    async (taskData: TaskFormSubmission): Promise<Task | undefined> => {
      if (!selectedTask) return;
      const { syncToCalendar, subtasks: ignoredSubtasks, ...taskPayload } = taskData;
      void ignoredSubtasks;
      const updated = absorbSpawnedTasks(await updateTask(selectedTask.id, taskPayload));
      // Completed from the edit form: the same question.
      if (selectedTask.progressStatus !== 'COMPLETED' && updated.progressStatus === 'COMPLETED') {
        askIfFinishedOnTime([updated]);
      }
      const finalTask = await applyCalendarSync(updated, !!syncToCalendar);
      setTasks((prev) => prev.map((t) => (t.id === finalTask.id ? finalTask : t)));
      setSelectedTask(finalTask);
      setIsEditing(false);
      notify(translateNow('quickWins.taskUpdated', { title: finalTask.title }), 'success');
      return finalTask;
    },
    [selectedTask, absorbSpawnedTasks, applyCalendarSync, setTasks, setSelectedTask, setIsEditing, notify]
  );

  const handleDeleteTask = useCallback(async () => {
    if (!selectedTask) return;

    const confirmDelete = await confirm({
      title: translateNow('hook.deleteTask'),
      message: translateNow('hook.areYouSureYouWantTo'),
      confirmLabel: translateNow('hook.delete'),
      tone: 'danger',
    });
    if (!confirmDelete) return;

    // Only asks if the task really is synced. It makes no sense to
    // bother the user with a question about an event that never existed. "OK"
    // is the default answer (Enter is enough) because whoever has the task
    // synced normally wants both sides to match.
    const shouldRemoveFromCalendar =
      !!selectedTask.googleCalendarEventId &&
      (await confirm({
        title: translateNow('hook.googleCalendar'),
        message: translateNow('hook.alsoRemoveTheLinkedEventFrom'),
        confirmLabel: translateNow('hook.removeEvent'),
        cancelLabel: translateNow('hook.keepEvent'),
      }));

    try {
      if (shouldRemoveFromCalendar) {
        try {
          await unsyncTaskFromCalendar(selectedTask.id);
        } catch {
          // Failing to remove from the Calendar must not block deleting the task.
          // An orphan event stays in Google, but it can be deleted by hand.
        }
      }
      const deleted = selectedTask;
      await deleteTask(deleted.id);
      setTasks((prev) => prev.filter((t) => t.id !== deleted.id));
      closeDetailModal();
      offerUndoDelete({
        message: translateNow('undoDelete.task', { title: deleted.title }),
        restore: () => restoreTask(deleted),
        onRestored: (restored) =>
          setTasks((prev) =>
            [...prev, restored].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
          ),
      });
    } catch {
      notify(translateNow('hook.couldNotDeleteTheTaskPlease'), 'error');
    }
  }, [selectedTask, setTasks, closeDetailModal, confirm, notify, offerUndoDelete]);

  // Duplicate function fixed!
  const handleDuplicateTask = useCallback(async () => {
    if (!selectedTask) return;

    const confirmDuplicate = await confirm({
      title: translateNow('hook.duplicateTask'),
      message: translateNow('hook.doYouWantToDuplicateThis'),
      confirmLabel: translateNow('hook.duplicate'),
    });
    if (!confirmDuplicate) return;

    try {
      // Uses .type and .academicType to respect the frontend Task model
      const newTaskData = {
        title: translateNow('hook.copySuffix', { title: selectedTask.title }),
        areaId: selectedTask.areaId,
        date: selectedTask.date,
        type: selectedTask.type,
        academicType: selectedTask.academicType,
        topics: selectedTask.topics,
        weightPercentage: selectedTask.weightPercentage,
        difficulty: selectedTask.difficulty,
        referenceLink: selectedTask.referenceLink,
        targetGrade: selectedTask.targetGrade,
        // Full copy: everything that describes the task itself. What is state
        // (progress, real grade, Calendar event, time already studied)
        // is left out on purpose, so the copy starts clean.
        periodId: selectedTask.periodId ?? undefined,
        priority: selectedTask.priority ?? undefined,
        notes: selectedTask.notes ?? undefined,
        tags: selectedTask.tags,
        estimatedMinutes: selectedTask.estimatedMinutes ?? undefined,
        calendarDurationMinutes: selectedTask.calendarDurationMinutes ?? undefined,
        // Readiness and two phases also describe the task (the same that a
        // pack copies).
        effort: selectedTask.effort ?? null,
        dateCertainty: selectedTask.dateCertainty,
        isBlocked: selectedTask.isBlocked,
        availableFrom: selectedTask.availableFrom ?? null,
        submissionDate: selectedTask.submissionDate ?? null,
        // Copies the checklist (all steps go back to "to do").
        subtasks: (selectedTask.subtasks ?? []).map((s) => s.title),
      };

      await handleCreateTask(newTaskData);
      closeDetailModal();
    } catch {
      // Failing to duplicate is always a network/API error in this flow (the
      // creation itself already handles its own validation errors), so we
      // do not need the error object to give a useful message here.
      notify(translateNow('hook.couldNotDuplicateTheTaskPlease'), 'error');
    }
  }, [selectedTask, handleCreateTask, closeDetailModal, confirm, notify]);

  return {
    isCreateModalOpen,
    openCreateModal,
    closeCreateModal,
    handleCreateTask,
    handleUpdateTask,
    handleDeleteTask,
    handleDuplicateTask,
  };
}
