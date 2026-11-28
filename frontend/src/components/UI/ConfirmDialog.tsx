import { useEffect, useRef } from 'react';
import Button from './Button';
import { useEscapeLayer } from './modalStack';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  tone: 'default' | 'danger';
  // The action in progress: disables the buttons (and Esc/outside click do
  // not cancel).
  isBusy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

// Centered confirmation dialog. Initial focus on "Cancel" when the action
// is destructive (Enter does not delete by mistake) and on "Confirm" in
// the others.
export default function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone,
  isBusy = false,
  error = null,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancel = () => {
    if (!isBusy) onCancel();
  };
  const initialFocusRef = useRef<HTMLDivElement>(null);

  // Escape: only the top layer reacts (the Modal underneath stays open).
  useEscapeLayer(true, () => {
    if (!isBusy) onCancel();
  });

  // Returns focus to whatever had it before the dialog opened.
  useEffect(() => {
    const previous = document.activeElement;
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  useEffect(() => {
    const target = initialFocusRef.current?.querySelector<HTMLButtonElement>(
      tone === 'danger' ? '[data-role="cancel"]' : '[data-role="confirm"]',
    );
    target?.focus();
  }, [tone, isBusy]);

  return (
    <div
      className="motion-backdrop fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onClick={cancel}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
        className="motion-modal w-full max-w-sm rounded-xl border border-neutral-800 bg-neutral-900 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-dialog-title" className="text-lg font-bold text-white">
          {title}
        </h2>
        <p id="confirm-dialog-message" className="mt-2 text-sm text-neutral-300 whitespace-pre-line">
          {message}
        </p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-400">
            {error}
          </p>
        )}
        <div ref={initialFocusRef} className="mt-5 flex justify-end gap-3">
          <Button type="button" variant="secondary" data-role="cancel" disabled={isBusy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === 'danger' ? 'danger' : 'primary'}
            data-role="confirm"
            disabled={isBusy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
