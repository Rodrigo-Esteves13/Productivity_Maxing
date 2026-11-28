import { useEffect, useRef } from 'react';

// Global stack of modal layers (Modal and ConfirmDialog). Only the top
// one handles Escape, so that cancelling a confirmation does not also
// close the modal underneath.
const stack: symbol[] = [];

export function pushLayer(id: symbol): void {
  stack.push(id);
}

export function removeLayer(id: symbol): void {
  const i = stack.lastIndexOf(id);
  if (i >= 0) stack.splice(i, 1);
}

export function isTopLayer(id: symbol): boolean {
  return stack.length > 0 && stack[stack.length - 1] === id;
}

// Registers the layer while `active` and calls `onEscape` only when it is the top one.
export function useEscapeLayer(active: boolean, onEscape: () => void): void {
  const handlerRef = useRef(onEscape);
  useEffect(() => {
    handlerRef.current = onEscape;
  });

  useEffect(() => {
    if (!active) return;
    const id = Symbol('layer');
    pushLayer(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !isTopLayer(id)) return;
      handlerRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      removeLayer(id);
    };
  }, [active]);
}
