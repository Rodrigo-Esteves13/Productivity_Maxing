import { createContext } from 'react';
import type { AcademicTaskTypeOption, Area, Task } from '../types/models';

export interface DashboardData {
  // Academic tasks of the period (in plan mode, with the planned grades).
  academicTasks: Task[];
  // All tasks of the period (any type), for the balance card.
  allTasks: Task[];
  // Only the Areas with academic tasks.
  academicAreas: Area[];
  academicTaskTypes: AcademicTaskTypeOption[];
  // Scale of the active program; '' without a program (the cards that use
  // it are not rendered in that case).
  gradeScale: string;
}

export const DashboardDataContext = createContext<DashboardData | null>(null);
