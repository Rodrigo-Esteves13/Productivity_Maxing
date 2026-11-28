import { createContext } from 'react';

export type ToastKind = 'success' | 'error' | 'info';

// Optional button inside the message (e.g. "Undo"). Clicking runs the
// action and closes the message.
export interface ToastAction {
  label: string;
  onAction: () => void;
}

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  // 'danger' paints the confirm button red (delete, revoke, clear).
  tone?: 'default' | 'danger';
}

export interface FeedbackContextValue {
  // Shows a short message that disappears on its own (replaces alert()).
  notify: (message: string, kind?: ToastKind, action?: ToastAction) => void;
  // Opens a confirmation dialog and resolves true/false (replaces window.confirm()).
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

export const FeedbackContext = createContext<FeedbackContextValue | null>(null);
