import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import { useNavigate } from 'react-router-dom';
import { createTask } from '../../api/tasksService';
import { getTaskMetadata } from '../../api/metadataService';
import { getNotebookEntry } from '../../api/notebookService';
import { getClassGroupNote } from '../../api/classGroupsService';
import { notebookEntryPath, classGroupNotePath } from '../../lib/appLinks';
import type { QuickAddPriority } from '../../lib/parseQuickAddTask';
import { setLastUsedAreaId } from '../../lib/lastUsedArea';
import { isGoneError, recordRecent, removeRecent, type RecentEntry } from '../../lib/paletteRecents';
import { OPEN_SHORTCUTS_HELP_EVENT } from '../../lib/shortcutSequence';
import type { PaletteTaskActionId } from '../../lib/paletteActions';
import type { Task } from '../../types/models';
import { useI18n } from '../../i18n/useI18n';
import { useCompleteWithUndo } from '../../hooks/useCompleteWithUndo';
import { useQuickReschedule } from '../../hooks/useQuickReschedule';
import { useActiveStudySession } from '../../context/useActiveStudySession';
import { useFeedback } from '../../context/useFeedback';
import {
  QUICK_ADD_DIFFICULTY,
  QUICK_ADD_TASK_TYPE,
  type IndexedTask,
  type PaletteItem,
  type QuickAddItem,
} from './buildPaletteItems';
import { SHORTCUTS_COMMAND_ID } from './navCommands';

// Words that identify each level in the priority catalog.
const PRIORITY_MATCH: Record<QuickAddPriority, string[]> = {
  HIGH: ['high', 'alta', 'urgent'],
  MEDIUM: ['medium', 'media', 'média'],
  LOW: ['low', 'baixa'],
};

interface PaletteActionsOptions {
  setIsOpen: Dispatch<SetStateAction<boolean>>;
  userId: string | undefined;
  shortcutsEnabled: boolean;
  taskIndex: IndexedTask[];
  tasksLoaded: boolean;
  setTasks: Dispatch<SetStateAction<Task[] | null>>;
  setRecents: Dispatch<SetStateAction<RecentEntry[]>>;
}

// What happens when choosing a Ctrl+K row: navigate, create the quick-add
// task and the quick actions on a task.
export function usePaletteActions({
  setIsOpen,
  userId,
  shortcutsEnabled,
  taskIndex,
  tasksLoaded,
  setTasks,
  setRecents,
}: PaletteActionsOptions) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { notify } = useFeedback();
  const { activeSession, start: startStudySession } = useActiveStudySession();
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Quick actions on the highlighted task. They reuse the same Dashboard
  // hooks (done with Undo, postpone to tomorrow), so postponedCount
  // and the calendar follow the same rules; the local list stays up to date.
  const setTaskList = useCallback<Dispatch<SetStateAction<Task[]>>>(
    (action) => {
      setTasks((prev) => {
        const base = prev ?? [];
        return typeof action === 'function' ? action(base) : action;
      });
    },
    [setTasks],
  );
  const { completeOne } = useCompleteWithUndo(setTaskList);
  const onPostponed = useCallback(
    (updated: Task) => {
      setTasks((prev) => (prev ? prev.map((task) => (task.id === updated.id ? { ...task, ...updated } : task)) : prev));
      notify(t('paletteActions.postponed'), 'success');
    },
    [notify, t, setTasks],
  );
  const { rescheduleToTomorrow } = useQuickReschedule(onPostponed);

  const createQuickTask = async (item: QuickAddItem) => {
    if (isCreating || !item.area) return;
    setIsCreating(true);
    setCreateError('');
    try {
      // Written priority -> real catalog key (the admin may have
      // renamed the keys; compared with key or label). Failing here never
      // prevents creating the task: it just has no priority.
      let priorityKey: string | undefined;
      if (item.priority) {
        try {
          const meta = await getTaskMetadata();
          priorityKey = (meta.priorities ?? []).find((p) => {
            const hints = PRIORITY_MATCH[item.priority as QuickAddPriority];
            return hints.some((h) => p.key.toLowerCase().includes(h) || p.label.toLowerCase().includes(h));
          })?.key;
        } catch {
          priorityKey = undefined;
        }
      }
      const created: unknown = await createTask({
        areaId: item.area.id,
        title: item.title,
        date: item.dateIso,
        type: QUICK_ADD_TASK_TYPE,
        difficulty: QUICK_ADD_DIFFICULTY,
        ...(priorityKey ? { priority: priorityKey } : {}),
      });
      setLastUsedAreaId(item.area.id);
      // Keep the lazily-loaded task list in sync so a following search in
      // the same session can find the task that was just created.
      if (typeof created === 'object' && created !== null && 'id' in created) {
        setTasks((prev) => (prev ? [...prev, created as Task] : prev));
        setIsOpen(false);
        navigate(`/tasks?open=${String((created as { id: unknown }).id)}`);
      } else {
        setIsOpen(false);
        navigate('/tasks');
      }
    } catch {
      // Palette stays open with the typed text intact, so nothing is lost.
      setCreateError(t('palette.error'));
    } finally {
      setIsCreating(false);
    }
  };

  // The recent item no longer exists: removed from the list and storage, with a notice.
  const dropRecent = (recent: RecentEntry) => {
    removeRecent(userId, recent.kind, recent.id);
    setRecents((prev) => prev.filter((r) => !(r.kind === recent.kind && r.id === recent.id)));
    notify(t('paletteShortcuts.recentGone'), 'info');
  };

  // Notes (notebook/classGroup) are only known to still exist by asking the server;
  // 404/403 = deleted or no access. Another failure (network) goes on to the page,
  // which shows its own error.
  const openRemoteRecent = async (recent: RecentEntry, path: string) => {
    try {
      if (recent.kind === 'notebook') await getNotebookEntry(recent.id);
      else if (recent.parentId) await getClassGroupNote(recent.parentId, recent.id);
    } catch (err) {
      if (isGoneError(err)) {
        dropRecent(recent);
        return;
      }
    }
    setIsOpen(false);
    recordRecent(userId, recent);
    navigate(path);
  };

  const selectItem = (item: PaletteItem) => {
    if (item.kind === 'quick-add') {
      void createQuickTask(item);
      return;
    }
    const remember = (entry: RecentEntry) => {
      if (shortcutsEnabled) recordRecent(userId, entry);
    };
    if (item.kind === 'recent') {
      const { recent, path } = item;
      if (recent.kind === 'task' && tasksLoaded && !taskIndex.some((entry) => entry.task.id === recent.id)) {
        dropRecent(recent);
        return;
      }
      if (recent.kind === 'notebook' || recent.kind === 'classGroupNote') {
        void openRemoteRecent(recent, path);
        return;
      }
      setIsOpen(false);
      remember(recent);
      if (recent.id === SHORTCUTS_COMMAND_ID) window.dispatchEvent(new Event(OPEN_SHORTCUTS_HELP_EVENT));
      else navigate(path);
      return;
    }
    setIsOpen(false);
    if (item.kind === 'nav') {
      if (item.id === SHORTCUTS_COMMAND_ID) {
        window.dispatchEvent(new Event(OPEN_SHORTCUTS_HELP_EVENT));
      } else {
        remember({ kind: 'nav', id: item.id });
        navigate(item.path);
      }
    } else if (item.kind === 'task') {
      remember({ kind: 'task', id: item.task.id, label: item.label });
      navigate(`/tasks?open=${item.task.id}`);
    } else if (item.kind === 'classGroupNote') {
      remember({ kind: 'classGroupNote', id: item.note.id, parentId: item.note.classGroupId, label: item.label });
      navigate(classGroupNotePath(item.note.classGroupId, item.note.id));
    } else {
      // ?entry=<id>: the Notebook reacts to the parameter even when it is already
      // open (before it went through sessionStorage, read only on mount: already on
      // /notebook nothing happened and an old snapshot opened later) and
      // requests the current version of the entry from the server.
      remember({ kind: 'notebook', id: item.entry.id, label: item.label });
      navigate(notebookEntryPath(item.entry.id));
    }
  };

  const actionContext = { hasActiveSession: activeSession !== null };

  const runTaskAction = async (task: Task, id: PaletteTaskActionId) => {
    setIsOpen(false);
    if (id === 'done') {
      await completeOne(task);
    } else if (id === 'postpone') {
      await rescheduleToTomorrow(null, task);
    } else {
      // The session is created right here (the Focus page does not receive the task via URL);
      // the timer and the Focus card show the running session.
      const started = await startStudySession({ taskId: task.id, areaId: task.areaId });
      if (started) navigate('/focus');
      else notify(t('paletteActions.focusFailed'), 'error');
    }
  };

  return { isCreating, createError, setCreateError, selectItem, runTaskAction, actionContext };
}
