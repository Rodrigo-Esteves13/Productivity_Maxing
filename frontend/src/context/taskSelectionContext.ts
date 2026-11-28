import { createContext, useContext } from 'react';

export interface TaskSelectionValue {
  selectedIds: ReadonlySet<string>;
  toggleSelect: (id: string) => void;
  toggleSelectMany: (ids: string[]) => void;
}

// Selection of the Tasks page, shared by every view. Without a provider the
// views render no checkboxes.
export const TaskSelectionContext = createContext<TaskSelectionValue | null>(null);

export function useTaskSelectionContext(): TaskSelectionValue | null {
  return useContext(TaskSelectionContext);
}

// While something is selected, drag-and-drop is switched off.
export function useIsSelectingTasks(): boolean {
  return (useTaskSelectionContext()?.selectedIds.size ?? 0) > 0;
}
