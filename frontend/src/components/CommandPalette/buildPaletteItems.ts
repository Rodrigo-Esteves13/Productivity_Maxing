// Pure construction of the Ctrl+K items: task indexing, section order
// and limits. No React, no network and no localStorage.
import {
  matchAreaInText,
  parseQuickAddTask,
  quickAddToIsoDate,
  type QuickAddPriority,
} from '../../lib/parseQuickAddTask';
import { recentPath, type RecentEntry } from '../../lib/paletteRecents';
import { foldText, snippetAround, type TextSnippet } from '../../lib/textSearch';
import { ACADEMIC_TASK_TYPE_KEY } from '../../lib/constants';
import type { Area, Task, NotebookSearchResult, ClassGroupNoteSearchResult } from '../../types/models';
import { NAV_COMMANDS } from './navCommands';

export const MAX_TASK_RESULTS = 6;
const RECENT_ID_PREFIX = 'recent';
export const MAX_NOTEBOOK_RESULTS = 6;
export const MAX_CLASS_GROUP_NOTE_RESULTS = 4;

// Quick-add defaults. Type matches the Dashboard's own default task type
// (DASHBOARD_TASK_TYPE_KEY) - this is a student app first - and MEDIUM is
// the neutral middle of the Difficulty scale. Both are shown in the row
// so nothing about the created task is a hidden decision, and both are
// one click away from being edited afterwards on the Tasks page.
export const QUICK_ADD_TASK_TYPE = ACADEMIC_TASK_TYPE_KEY;
export const QUICK_ADD_DIFFICULTY = 'MEDIUM';
// Typing "+" first forces quick-add mode (only the create row is shown),
// so a stray Enter on a normal search can never create a task by accident.
export const QUICK_ADD_PREFIX = '+';

export type PaletteItem =
  | { kind: 'nav'; id: string; label: string; path: string }
  // Recently chosen (only with an empty search). path: rebuilt from
  // kind + id (never read from storage).
  | { kind: 'recent'; id: string; label: string; recent: RecentEntry; path: string }
  // detail: where the text appeared when not in the title (notes or step).
  | { kind: 'task'; id: string; label: string; task: Task; detail?: { prefix: string; snippet: TextSnippet } }
  | { kind: 'notebook'; id: string; label: string; entry: NotebookSearchResult }
  | { kind: 'classGroupNote'; id: string; label: string; note: ClassGroupNoteSearchResult }
  | {
      kind: 'quick-add';
      id: 'quick-add';
      label: string;
      title: string;
      dateIso: string;
      dateKey: string;
      time: string | null;
      area: Area | null;
      priority: QuickAddPriority | null;
    };

export type QuickAddItem = Extract<PaletteItem, { kind: 'quick-add' }>;

export interface IndexedTask {
  task: Task;
  title: string;
  notes: string;
  subtasks: string[];
}

// Title, notes and steps of each task already without accents/uppercase.
export function indexTasks(tasks: Task[]): IndexedTask[] {
  return tasks.map((task) => ({
    task,
    title: foldText(task.title),
    notes: task.notes ? foldText(task.notes) : '',
    subtasks: (task.subtasks ?? []).map((subtask) => foldText(subtask.title)),
  }));
}

export interface BuildPaletteItemsInput {
  query: string;
  taskIndex: IndexedTask[];
  // Task list loaded successfully.
  tasksLoaded: boolean;
  notebookResults: NotebookSearchResult[];
  classGroupNoteResults: ClassGroupNoteSearchResult[];
  // null = not loaded yet.
  areas: Area[] | null;
  // Area used in the last quick-add.
  lastUsedAreaId: string | null;
  isAdmin: boolean;
  recents: RecentEntry[];
  shortcutsEnabled: boolean;
  t: (key: string) => string;
}

export function buildPaletteItems({
  query,
  taskIndex,
  tasksLoaded,
  notebookResults,
  classGroupNoteResults,
  areas,
  lastUsedAreaId,
  isAdmin,
  recents,
  shortcutsEnabled,
  t,
}: BuildPaletteItemsInput): PaletteItem[] {
  const trimmed = query.trim();
  const isQuickAddMode = trimmed.startsWith(QUICK_ADD_PREFIX);
  const quickText = isQuickAddMode ? trimmed.slice(QUICK_ADD_PREFIX.length).trim() : trimmed;
  const q = trimmed.toLowerCase();

  // Area the new task would land in: last one used via quick-add if it
  // still exists, otherwise the first available.
  let quickArea: Area | null = null;
  if (areas && areas.length > 0) {
    quickArea = areas.find((a) => a.id === lastUsedAreaId) ?? areas[0];
  }

  const quickAddItems: PaletteItem[] = [];
  if (quickText !== '') {
    const parsed = parseQuickAddTask(quickText);
    // An Area written in the text ("Exame SO ...") beats the last used one.
    const textArea = areas ? matchAreaInText(quickText, areas) : null;
    quickAddItems.push({
      kind: 'quick-add',
      id: 'quick-add',
      label: parsed.title,
      title: parsed.title,
      dateIso: quickAddToIsoDate(parsed.date, parsed.time),
      dateKey: parsed.date,
      time: parsed.time,
      area: textArea ?? quickArea,
      priority: parsed.priority,
    });
  }

  if (isQuickAddMode) return quickAddItems;

  const navMatches: PaletteItem[] = NAV_COMMANDS.filter((c) => !c.adminOnly || isAdmin)
    .map((c) => ({ command: c, label: t(c.labelKey) }))
    .filter(({ command, label }) => q === '' || label.toLowerCase().includes(q) || command.keywords?.some((k) => k.includes(q)))
    .map(({ command, label }) => ({ kind: 'nav', id: command.id, label, path: command.path }));

  // Recents first, only without a search. Nav re-resolved by id (label
  // always translated; dropped if it no longer exists and is admin only); the others
  // rebuild the path from kind + id and bring the stored label (tasks:
  // the current title, and dropped if the loaded list no longer has them). Nav
  // rows already shown here are removed from the normal list to avoid repeats.
  const recentMatches: PaletteItem[] = [];
  if (q === '' && shortcutsEnabled) {
    const navById = new Map(navMatches.map((m) => [m.id, m]));
    const taskTitleById = tasksLoaded ? new Map(taskIndex.map((entry) => [entry.task.id, entry.task.title])) : null;
    for (const recent of recents) {
      if (recent.kind === 'nav') {
        const nav = navById.get(recent.id);
        if (nav && nav.kind === 'nav') {
          recentMatches.push({ kind: 'recent', id: `${RECENT_ID_PREFIX}-nav-${recent.id}`, label: nav.label, recent, path: nav.path });
        }
        continue;
      }
      const path = recentPath(recent);
      let label = recent.label;
      if (recent.kind === 'task' && taskTitleById) label = taskTitleById.get(recent.id);
      if (path && label) {
        recentMatches.push({ kind: 'recent', id: `${RECENT_ID_PREFIX}-${recent.kind}-${recent.id}`, label, recent, path });
      }
    }
  }
  const recentNavIds = new Set(recentMatches.flatMap((m) => (m.kind === 'recent' && m.recent.kind === 'nav' ? [m.recent.id] : [])));
  const restNavMatches = navMatches.filter((m) => !recentNavIds.has(m.id));

  // Tasks only searched once there's a query - with no query, showing 6
  // arbitrary tasks above the fold isn't useful; the nav commands are.
  // Title first; then those that only have the text in the notes or a step,
  // with the excerpt where it appeared (only for those actually
  // shown).
  const taskMatches: PaletteItem[] = [];
  if (q !== '') {
    const fq = foldText(trimmed);
    const inBody: { task: Task; subtaskIndex: number }[] = [];
    for (const entry of taskIndex) {
      if (entry.title.includes(fq)) {
        taskMatches.push({ kind: 'task', id: entry.task.id, label: entry.task.title, task: entry.task });
      } else if (entry.notes.includes(fq)) {
        inBody.push({ task: entry.task, subtaskIndex: -1 });
      } else {
        const subtaskIndex = entry.subtasks.findIndex((title) => title.includes(fq));
        if (subtaskIndex !== -1) inBody.push({ task: entry.task, subtaskIndex });
      }
    }
    for (const { task, subtaskIndex } of inBody) {
      if (taskMatches.length >= MAX_TASK_RESULTS) break;
      const inNotes = subtaskIndex === -1;
      const snippet = snippetAround(inNotes ? (task.notes ?? '') : (task.subtasks?.[subtaskIndex]?.title ?? ''), fq);
      taskMatches.push({
        kind: 'task',
        id: task.id,
        label: task.title,
        task,
        ...(snippet ? { detail: { prefix: t(inNotes ? 'palette.inNotes' : 'palette.inSubtask'), snippet } } : {}),
      });
    }
    taskMatches.splice(MAX_TASK_RESULTS);
  }

  const notebookMatches: PaletteItem[] =
    q === ''
      ? []
      : notebookResults
          .slice(0, MAX_NOTEBOOK_RESULTS)
          .map((entry) => ({ kind: 'notebook', id: entry.id, label: entry.title, entry }));

  const classGroupNoteMatches: PaletteItem[] =
    q === ''
      ? []
      : classGroupNoteResults
          .slice(0, MAX_CLASS_GROUP_NOTE_RESULTS)
          .map((note) => ({ kind: 'classGroupNote', id: note.id, label: `${note.title} (${note.classGroupName})`, note }));

  // Quick-add goes LAST, never first: Enter on a normal search must keep
  // opening the top match, not creating a task named after the query.
  return [...recentMatches, ...restNavMatches, ...taskMatches, ...notebookMatches, ...classGroupNoteMatches, ...quickAddItems];
}
