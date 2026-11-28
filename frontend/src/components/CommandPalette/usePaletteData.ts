import { useEffect, useMemo, useRef, useState } from 'react';
import { getUserAreas } from '../../api/areasService';
import { getUserTasks } from '../../api/tasksService';
import { searchNotebook } from '../../api/notebookService';
import { searchClassGroupNotes } from '../../api/classGroupsService';
import { loadRecents, removeRecent, type RecentEntry } from '../../lib/paletteRecents';
import type { Area, Task, NotebookSearchResult, ClassGroupNoteSearchResult } from '../../types/models';
import { indexTasks } from './buildPaletteItems';

// Unlike tasks (preloaded at once and filtered
// locally), the notebook can have many entries per Area, so it goes
// on demand to the existing GET /notebook/search endpoint, with debounce
// to avoid hammering the API on every key press.
const NOTEBOOK_SEARCH_DEBOUNCE_MS = 250;

interface PaletteDataOptions {
  isOpen: boolean;
  query: string;
  userId: string | undefined;
  shortcutsEnabled: boolean;
}

// Ctrl+K data: recents, tasks and Areas (on demand, on first open) and the
// search of the notebook and classGroup notes.
export function usePaletteData({ isOpen, query, userId, shortcutsEnabled }: PaletteDataOptions) {
  const [recents, setRecents] = useState<RecentEntry[]>([]);
  const [tasks, setTasks] = useState<Task[] | null>(null);
  // Task list loaded successfully (a failure leaves [] and does not prove that
  // a recent task no longer exists).
  const [tasksLoaded, setTasksLoaded] = useState(false);
  const [notebookResults, setNotebookResults] = useState<NotebookSearchResult[]>([]);
  const [classGroupNoteResults, setClassGroupNoteResults] = useState<ClassGroupNoteSearchResult[]>([]);
  // null = not fetched yet (lazy, same as tasks); [] = fetched, none exist.
  const [areas, setAreas] = useState<Area[] | null>(null);
  // Lists requested on first open. A failure (e.g. Render cold
  // start) is no longer the final answer: requests again on the next open.
  // And whose they are: after logout + login with another account (SPA, without
  // reload) the previous account's lists cannot be used (F-07).
  const tasksFailedRef = useRef(false);
  const areasFailedRef = useRef(false);
  const listsUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRecents(shortcutsEnabled ? loadRecents(userId) : []);

    // Tasks are fetched lazily on first open rather than eagerly on every
    // page load - the palette is opt-in (Cmd/Ctrl+K), no reason to make
    // every page pay for a tasks fetch it might never need. Not
    // re-fetched on subsequent opens in the same session; the task list
    // rarely changes fast enough within one sitting to matter here, and
    // this avoids hammering the API every time someone hits Cmd+K.
    const currentUserId = userId ?? null;
    const otherUser = listsUserIdRef.current !== currentUserId;
    listsUserIdRef.current = currentUserId;
    if (otherUser) {
      setTasks(null);
      setTasksLoaded(false);
      setAreas(null);
    }

    if (tasks === null || otherUser || tasksFailedRef.current) {
      tasksFailedRef.current = false;
      getUserTasks()
        .then((list) => {
          setTasks(list);
          setTasksLoaded(true);
        })
        .catch(() => {
          tasksFailedRef.current = true;
          setTasks([]);
          setTasksLoaded(false);
        });
    }

    // Same lazy approach for Areas - only needed by quick-add, so it is
    // fetched on first open, not on every page load.
    if (areas === null || otherUser || areasFailedRef.current) {
      areasFailedRef.current = false;
      getUserAreas()
        .then(setAreas)
        .catch(() => {
          areasFailedRef.current = true;
          setAreas([]);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Notebook search (title, content, course, formatted date, see
  // NotebookService.search in the backend) whenever the query changes, with
  // debounce. Before this, Cmd+K only found Tasks: the notebook
  // content was invisible to global search.
  useEffect(() => {
    if (!isOpen) return;
    const q = query.trim();
    if (q === '') {
      setNotebookResults([]);
      setClassGroupNoteResults([]);
      return;
    }

    let cancelled = false;
    const id = window.setTimeout(() => {
      searchNotebook(q)
        .then((results) => {
          if (!cancelled) setNotebookResults(results);
        })
        .catch(() => {
          if (!cancelled) setNotebookResults([]);
        });
      // ClassGroup notes: same search, same debounce.
      searchClassGroupNotes(q)
        .then((results) => {
          if (!cancelled) setClassGroupNoteResults(results);
        })
        .catch(() => {
          if (!cancelled) setClassGroupNoteResults([]);
        });
    }, NOTEBOOK_SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(id);
    };
  }, [isOpen, query]);

  // Computed once per load, not on every keystroke.
  const taskIndex = useMemo(() => indexTasks(tasks ?? []), [tasks]);

  // Recents of tasks that no longer exist are removed from storage (write only).
  useEffect(() => {
    if (!tasksLoaded || !userId) return;
    const ids = new Set(taskIndex.map((entry) => entry.task.id));
    for (const recent of loadRecents(userId)) {
      if (recent.kind === 'task' && !ids.has(recent.id)) removeRecent(userId, 'task', recent.id);
    }
  }, [tasksLoaded, taskIndex, userId]);

  return {
    recents,
    setRecents,
    setTasks,
    tasksLoaded,
    taskIndex,
    notebookResults,
    classGroupNoteResults,
    areas,
  };
}
