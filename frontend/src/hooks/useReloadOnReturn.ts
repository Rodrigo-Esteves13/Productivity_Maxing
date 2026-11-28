import { createContext, useContext, useEffect, useRef } from 'react';

// true in the visible tab. Outside a kept-mounted panel it is always true.
export const TabActiveContext = createContext(true);

// A tab that stays mounted (components/UI/KeepAlivePanels) reads the data
// again when the user returns to it. `reload` must be silent (the useLoadOnce
// one is), so the content does not go back to the skeleton.
export function useReloadOnReturn(...reloads: (() => void)[]): void {
  const isActive = useContext(TabActiveContext);
  const wasActiveRef = useRef(isActive);
  const reloadsRef = useRef(reloads);
  useEffect(() => {
    reloadsRef.current = reloads;
  });
  useEffect(() => {
    if (isActive && !wasActiveRef.current) for (const reload of reloadsRef.current) reload();
    wasActiveRef.current = isActive;
  }, [isActive]);
}
