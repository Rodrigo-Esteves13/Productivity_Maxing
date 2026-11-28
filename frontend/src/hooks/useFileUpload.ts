import { useState } from 'react';
import type { ChangeEvent } from 'react';

interface UseFileUploadParams {
  // Returns the error message, or null if the file is acceptable.
  validate: (file: File) => string | null;
  onUpload: (file: File) => Promise<void>;
  failureMessage: string;
  // Message when removing a file fails (shown in the same place).
  removeFailureMessage?: string;
}

// File choice in an <input type="file">: clears the input (so the same file
// can be chosen again), validates, uploads and stores the error.
// Notebook photos and attachments did exactly this, each in its own way.
export function useFileUpload({ validate, onUpload, failureMessage, removeFailureMessage }: UseFileUploadParams) {
  const [error, setError] = useState('');

  const handleChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const problem = validate(file);
    if (problem) {
      setError(problem);
      return;
    }

    setError('');
    try {
      await onUpload(file);
    } catch {
      setError(failureMessage);
    }
  };

  // Remove: before, the rejected promise escaped and the file stayed without
  // any warning.
  const handleRemove = async (remove: () => Promise<void>) => {
    setError('');
    try {
      await remove();
    } catch {
      setError(removeFailureMessage ?? failureMessage);
    }
  };

  return { error, handleChange, handleRemove };
}
