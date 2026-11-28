import { useState, type SyntheticEvent } from 'react';

// Marks a form as changed from any input/select/textarea inside the wrapper
// (events bubble up). Goes back to clean when the modal closes.
// Usage: <Modal isDirty={dirty.isDirty}><div onInput={dirty.markDirty}>...</div></Modal>
export function useDirtyForm(isOpen: boolean) {
  const [isDirty, setIsDirty] = useState(false);
  if (!isOpen && isDirty) setIsDirty(false);

  return {
    isDirty,
    markDirty: (e?: SyntheticEvent) => {
      // Ignores the "input" of buttons without a value (e.g. submit); only editable fields.
      const target = e?.target;
      if (target instanceof HTMLButtonElement) return;
      setIsDirty(true);
    },
  };
}
