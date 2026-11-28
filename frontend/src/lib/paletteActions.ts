import type { Task } from '../types/models';
import { tomorrowForTask } from './weekDates';

// Palette (Ctrl+K) quick actions on the highlighted task. Enter still opens
// the task; these are the secondary ones. Pure logic: the palette only draws.

export type PaletteTaskActionId = 'done' | 'postpone' | 'focus';

export interface PaletteTaskAction {
  id: PaletteTaskActionId;
  labelKey: string;
  // Shortcut: Enter with these modifiers ("mod" = Ctrl, or Cmd on Mac).
  mod: boolean;
  shift: boolean;
}

const ACTIONS: Record<PaletteTaskActionId, PaletteTaskAction> = {
  done: { id: 'done', labelKey: 'paletteActions.done', mod: true, shift: false },
  postpone: { id: 'postpone', labelKey: 'paletteActions.postpone', mod: false, shift: true },
  focus: { id: 'focus', labelKey: 'paletteActions.focus', mod: true, shift: true },
};

const COMPLETED_STATUS = 'COMPLETED';

export interface PaletteActionContext {
  // A study session is already running: only one at a time is allowed.
  hasActiveSession: boolean;
  now?: Date;
}

type ActionTask = Pick<Task, 'progressStatus' | 'date'>;

/** Postponing to tomorrow only makes sense if the task is not already for tomorrow or later. */
export function canPostponeToTomorrow(task: Pick<Task, 'date'>, now: Date = new Date()): boolean {
  const current = new Date(task.date);
  if (Number.isNaN(current.getTime())) return false;
  return tomorrowForTask(current, now).getTime() > current.getTime();
}

/** Secondary actions available for a task, in display order. */
export function paletteTaskActions(task: ActionTask, context: PaletteActionContext): PaletteTaskAction[] {
  if (task.progressStatus === COMPLETED_STATUS) return [];
  const actions: PaletteTaskAction[] = [ACTIONS.done];
  if (canPostponeToTomorrow(task, context.now)) actions.push(ACTIONS.postpone);
  if (!context.hasActiveSession) actions.push(ACTIONS.focus);
  return actions;
}

interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Which action an Enter with modifiers asks for (null = plain Enter: open the
 * task). Ctrl/Cmd+Enter = done, Shift+Enter = tomorrow, Ctrl/Cmd+Shift+Enter =
 * focus.
 */
export function actionForKey(event: KeyLike): PaletteTaskActionId | null {
  if (event.key !== 'Enter' || event.altKey) return null;
  const mod = event.ctrlKey || event.metaKey;
  if (mod && event.shiftKey) return 'focus';
  if (mod) return 'done';
  if (event.shiftKey) return 'postpone';
  return null;
}

/** Shortcut text of an action, for the buttons and the footer hint. */
export function shortcutLabel(action: Pick<PaletteTaskAction, 'mod' | 'shift'>, isMac: boolean): string {
  const parts: string[] = [];
  if (action.mod) parts.push(isMac ? 'Cmd' : 'Ctrl');
  if (action.shift) parts.push('Shift');
  parts.push('Enter');
  return parts.join('+');
}

/** The action only runs if it is in the task list (e.g. no "done" on a completed task). */
export function resolveAction(
  task: ActionTask,
  id: PaletteTaskActionId | null,
  context: PaletteActionContext,
): PaletteTaskActionId | null {
  if (!id) return null;
  return paletteTaskActions(task, context).some((action) => action.id === id) ? id : null;
}
