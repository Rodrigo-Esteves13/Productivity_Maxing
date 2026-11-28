import { useState } from 'react';

// "Ask for confirmation -> delete" flow of a modal: open, cancel or
// confirm, and always closes at the end (even if the delete fails). A
// failure calls onError (before, the rejection escaped and the modal closed
// without warning).
export function useConfirmDelete(onDelete: () => Promise<void>, onError?: () => void) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const confirm = async () => {
    setIsDeleting(true);
    try {
      await onDelete();
    } catch {
      onError?.();
    } finally {
      setIsDeleting(false);
      setIsConfirming(false);
    }
  };

  return {
    isConfirming,
    isDeleting,
    request: () => setIsConfirming(true),
    cancel: () => setIsConfirming(false),
    confirm,
  };
}
