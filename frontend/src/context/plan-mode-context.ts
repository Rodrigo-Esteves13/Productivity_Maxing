import { createContext } from 'react';
import type { GradeComponent } from '../types/models';

export interface PlanModeContextValue {
  isPlanMode: boolean;
  // Fills in the missing components (plan mode); identity outside it.
  planComponents: (components: GradeComponent[]) => GradeComponent[];
}

const identity = (components: GradeComponent[]) => components;

// Outside the Dashboard plan mode is never on: the hooks that read it
// (usePeriodGradeComponents, server averages) return the real data.
export const PlanModeContext = createContext<PlanModeContextValue>({
  isPlanMode: false,
  planComponents: identity,
});
