import { useState, type ReactNode } from 'react';
import { TabActiveContext } from '../../hooks/useReloadOnReturn';
import { addVisitedTab } from '../../lib/visitedTabs';

interface KeepAlivePanelsProps<T extends string> {
  active: T;
  render: (tab: T) => ReactNode;
}

// Tab panels that stay mounted after the first visit (only the active one
// is visible). Pass a `key` to forget everything when the context changes.
export default function KeepAlivePanels<T extends string>({ active, render }: KeepAlivePanelsProps<T>) {
  const [visited, setVisited] = useState<readonly T[]>([active]);
  const next = addVisitedTab(visited, active);
  // Adjustment during render (React pattern), without a delaying effect.
  if (next !== visited) setVisited(next);

  return (
    <>
      {next.map((tab) => (
        <div key={tab} hidden={tab !== active}>
          <TabActiveContext.Provider value={tab === active}>{render(tab)}</TabActiveContext.Provider>
        </div>
      ))}
    </>
  );
}
