import { isTypingInFormField } from './isTypingInFormField';

// Only modal dialogs block shortcuts (the shared Modal, the palette and the
// ConfirmDialog use aria-modal="true"); inline warnings with role="alertdialog"
// without aria-modal do not.
export const MODAL_DIALOG_SELECTOR =
  '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]';

// Screens with their own keyboard handling (quiz, flashcard review): the root carries
// this attribute and the palette shortcuts stay off while it exists.
export const SHORTCUTS_OFF_ATTR = 'data-shortcuts-off';
export const SHORTCUTS_OFF_SELECTOR = `[${SHORTCUTS_OFF_ATTR}]`;
export const SHORTCUTS_OFF_PROPS = { [SHORTCUTS_OFF_ATTR]: '' } as const;

// The Tasks detail dialog is the only modal where n/c/e/Delete make sense.
export const TASK_SHORTCUTS_SCOPE_ATTR = 'data-task-shortcuts-scope';
export const TASK_SHORTCUTS_SCOPE_SELECTOR = `[${TASK_SHORTCUTS_SCOPE_ATTR}]`;
export const TASK_SHORTCUTS_SCOPE_PROPS = { [TASK_SHORTCUTS_SCOPE_ATTR]: '' } as const;

// keyCode 229 = key processed by an IME (some browsers do not set isComposing).
const IME_KEY_CODE = 229;

export interface ShortcutKeyEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  keyCode: number;
  defaultPrevented: boolean;
  target: unknown;
}

interface DialogRoot {
  querySelector: (selector: string) => unknown;
  querySelectorAll: (selector: string) => ArrayLike<{ querySelector: (selector: string) => unknown }>;
}

// With allowedScope, only an open modal that does NOT contain that marker counts
// as blocking (e.g. the help on top of a task detail).
export function hasBlockingModalOpen(root: DialogRoot, allowedScope?: string): boolean {
  const dialogs = Array.from(root.querySelectorAll(MODAL_DIALOG_SELECTOR));
  if (!allowedScope) return dialogs.length > 0;
  return dialogs.some((dialog) => !dialog.querySelector(allowedScope));
}

export function hasShortcutsOffZone(root: DialogRoot): boolean {
  return root.querySelector(SHORTCUTS_OFF_SELECTOR) !== null;
}

export function isImeEvent(e: Pick<ShortcutKeyEvent, 'isComposing' | 'keyCode'>): boolean {
  return e.isComposing || e.keyCode === IME_KEY_CODE;
}

// Common guards for single-key shortcuts: modifiers, repeat, IME,
// event already handled, typing in a field, open modal.
export function shouldIgnoreShortcut(e: ShortcutKeyEvent, root: DialogRoot, allowedDialogScope?: string): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return true;
  if (isImeEvent(e) || e.defaultPrevented) return true;
  if (isTypingInFormField(e.target)) return true;
  return hasBlockingModalOpen(root, allowedDialogScope);
}
