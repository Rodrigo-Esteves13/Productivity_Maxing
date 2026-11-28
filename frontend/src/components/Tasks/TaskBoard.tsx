import { useCallback, useMemo, useState, type DragEvent } from 'react';
import type { Task } from '../../types/models';
import TaskBoardColumn from './TaskBoardColumn';

interface TaskBoardProps {
  // Already filtered and sorted by the page (archived, chosen order).
  tasks: Task[];
  // Columns, in enum order (comes from GET /tasks/meta).
  statuses: string[];
  // Changes with period, filters and order: each column goes back to the first block.
  resetKey?: string;
  onSelect: (task: Task) => void;
  onChangeStatus: (task: Task, status: string) => void;
}

const NO_TASKS: Task[] = [];

// Kanban board: one column per progress state. Columns scroll
// horizontally inside the board (the page never), with fixed width
// until there is space for all five side by side.
export default function TaskBoard({ tasks, statuses, resetKey, onSelect, onChangeStatus }: TaskBoardProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [overStatus, setOverStatus] = useState<string | null>(null);
  const [droppedId, setDroppedId] = useState<string | null>(null);

  const tasksByStatus = useMemo(() => {
    const groups = new Map<string, Task[]>(statuses.map((status) => [status, []]));
    for (const task of tasks) groups.get(task.progressStatus)?.push(task);
    return groups;
  }, [tasks, statuses]);

  const resetDrag = useCallback(() => {
    setDraggedId(null);
    setOverStatus(null);
  }, []);

  // Stable (useCallback) so memoized cards do not all re-render
  // each time one starts being dragged.
  const handleDragStart = useCallback((task: Task, e: DragEvent<HTMLLIElement>) => {
    setDraggedId(task.id);
    // Firefox requires a setData for the drag to start (see TaskGrid).
    e.dataTransfer.setData('text/plain', task.id);
    e.dataTransfer.effectAllowed = 'move';
  }, []);

  const handleDrop = (status: string, e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    const task = tasks.find((candidate) => candidate.id === draggedId);
    if (task && task.progressStatus !== status) {
      setDroppedId(task.id);
      onChangeStatus(task, status);
    }
    resetDrag();
  };

  return (
    <div className="overflow-x-auto pb-2">
      <div className="flex gap-3">
        {statuses.map((status) => (
          <TaskBoardColumn
            key={status}
            status={status}
            statuses={statuses}
            tasks={tasksByStatus.get(status) ?? NO_TASKS}
            resetKey={resetKey}
            draggedId={draggedId}
            droppedId={droppedId}
            isDragOver={overStatus === status && draggedId !== null}
            onDragOver={setOverStatus}
            onDrop={handleDrop}
            onSelect={onSelect}
            onChangeStatus={onChangeStatus}
            onDragStart={handleDragStart}
            onDragEnd={resetDrag}
          />
        ))}
      </div>
    </div>
  );
}
