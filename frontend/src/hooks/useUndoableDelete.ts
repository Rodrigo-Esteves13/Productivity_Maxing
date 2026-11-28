import { useCallback } from 'react';
import { useFeedback } from '../context/useFeedback';
import { useI18n } from '../i18n/useI18n';

export interface UndoableDeleteOptions<T = unknown> {
  // Toast message, already translated ("Task deleted").
  message: string;
  // Recreates the deleted record through the usual create endpoint, with the same data.
  restore: () => Promise<T>;
  // Runs after a successful restore (normally, to restore the local state).
  onRestored?: (restored: T) => void;
}

// Toast with "Undo" after deleting. Sibling pattern of useCompleteWithUndo:
// the delete was already done on the server and undo recreates the record with the same
// data (the id changes). If the recreation fails, shows an error.
export function useUndoableDelete() {
  const { notify } = useFeedback();
  const { t } = useI18n();

  return useCallback(
    <T>({ message, restore, onRestored }: UndoableDeleteOptions<T>) => {
      notify(message, 'success', {
        label: t('undo.action'),
        onAction: () => {
          restore()
            .then((restored) => onRestored?.(restored))
            .catch(() => notify(t('undo.failed'), 'error'));
        },
      });
    },
    [notify, t],
  );
}
