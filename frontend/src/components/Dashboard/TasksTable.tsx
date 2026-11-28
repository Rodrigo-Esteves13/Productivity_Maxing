import TasksTableHeader from './TasksTableHeader';
import TaskTableRow from './TaskTableRow';
import TaskCard from './TaskCard';
import ShowMoreTasksButton from '../UI/ShowMoreTasksButton';
import { useRevealedTasks } from '../../hooks/useRevealedTasks';
import type { Task, AcademicTaskTypeOption } from '../../types/models';
import type { TableDensity } from '../../hooks/useTableDensity';
import { useTasksTableColumnOrder } from '../../hooks/useTasksTableColumnOrder';
import type { TableSortState } from '../../hooks/useTableSort';
import type { TasksTableColumnId } from '../../lib/tasksTableColumns';
import { useI18n } from '../../i18n/useI18n';

interface TasksTableProps {
  // The complete filtered list: "select all" applies to all of them.
  tasks: Task[];
  // Changes with period, filters and order: back to the first rows.
  resetKey?: string;
  academicTaskTypes: AcademicTaskTypeOption[];
  onReschedule?: (e: React.MouseEvent | null, task: Task) => void;
  // Swipe right on the mobile cards (see SwipeableRow).
  onComplete?: (task: Task) => void;
  reschedulingId?: string | null;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  onToggleSelectAll?: () => void;
  density?: TableDensity;
  sort?: TableSortState<TasksTableColumnId> | null;
  onSortColumn?: (id: TasksTableColumnId) => void;
}

export default function TasksTable({ 
  tasks, 
  resetKey,
  academicTaskTypes,
  onReschedule,
  onComplete,
  reschedulingId,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  density = 'comfortable',
  sort = null,
  onSortColumn,
}: TasksTableProps) {
  const { t } = useI18n();
  const { columnOrder, reorderColumns } = useTasksTableColumnOrder();
  // No selected row stays unrevealed ("select all" takes the
  // whole list, and bulk actions do not touch hidden rows).
  const lastSelected = selectedIds?.size ? tasks.findLastIndex((task) => selectedIds.has(task.id)) : -1;
  const { visible, remaining, showMore } = useRevealedTasks(tasks, resetKey, lastSelected);

  if (tasks.length === 0) {
    return (
      <div className="bg-neutral-900/50 border border-neutral-800 rounded-xl overflow-hidden shadow-xl">
        <div className="px-4 py-8 text-center text-neutral-500">{t('ui.noTasksFound')}</div>
      </div>
    );
  }

  const allSelected = tasks.length > 0 && tasks.every((t) => selectedIds?.has(t.id));

  return (
    <div className="bg-neutral-900/50 border border-neutral-800 rounded-xl overflow-hidden shadow-xl">
      <div className="sm:hidden">
        {visible.map((task) => (
          <TaskCard 
            key={task.id} 
            task={task} 
            academicTaskTypes={academicTaskTypes} 
            onReschedule={onReschedule}
            onComplete={onComplete}
            isRescheduling={reschedulingId === task.id}
            isSelected={selectedIds?.has(task.id)}
            onToggleSelect={onToggleSelect}
          />
        ))}
      </div>

      <div className="hidden sm:block overflow-x-auto">
        <table className="w-full text-sm text-left text-neutral-300">
          <TasksTableHeader
            allSelected={allSelected}
            onToggleAll={onToggleSelectAll}
            columnOrder={columnOrder}
            onReorder={reorderColumns}
            sort={sort}
            onSortColumn={onSortColumn}
          />
          <tbody>
            {visible.map((task) => (
              <TaskTableRow 
                key={task.id} 
                task={task} 
                academicTaskTypes={academicTaskTypes} 
                onReschedule={onReschedule}
                isRescheduling={reschedulingId === task.id}
                isSelected={selectedIds?.has(task.id)}
                onToggleSelect={onToggleSelect}
                density={density}
                columnOrder={columnOrder}
              />
            ))}
          </tbody>
        </table>
      </div>
      <ShowMoreTasksButton remaining={remaining} onClick={showMore} />
    </div>
  );
}