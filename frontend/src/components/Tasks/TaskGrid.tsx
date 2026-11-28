import { useState, type DragEvent } from 'react';
import TaskCard from './TaskCard';
import ShowMoreTasksButton from '../UI/ShowMoreTasksButton';
import { useRevealedTasks } from '../../hooks/useRevealedTasks';
import SelectShownCheckbox from './SelectShownCheckbox';
import { useIsSelectingTasks, useTaskSelectionContext } from '../../context/taskSelectionContext';
import type { Task, Area } from '../../types/models';

interface TaskGridProps {
  tasks: Task[];
  // Changes with period, filters and order: goes back to the first cards.
  resetKey?: string;
  onSelect: (task: Task) => void;
  onReschedule?: (e: React.MouseEvent | null, task: Task) => void;
  onComplete?: (task: Task) => void;
  reschedulingId?: string | null;
  areas?: Area[];
  onMoveArea?: (task: Task, areaId: string) => void;
  onTogglePin?: (task: Task) => void;
  // Called with the full sequence of IDs already in the new order, as soon
  // as a drag ends on a target different from the source. See
  // useTasksPage.reorderTasksInState, which handles the optimistic update
  // and the PATCH /tasks/reorder. NOTE: since the whole card is draggable
  // (there is no dedicated "handle"), dragging from an interactive control
  // of the card (the Area select, the pin button) may compete with the
  // click on that control in some browsers. Acceptable for v1, but if it
  // is annoying in real use, the fix is to move `draggable` to a small
  // "drag" icon inside TaskCard instead of the whole wrapper.
  onReorder?: (orderedIds: string[]) => void;
}

export default function TaskGrid({
  tasks,
  resetKey,
  onSelect,
  onReschedule,
  onComplete,
  reschedulingId,
  areas,
  onMoveArea,
  onTogglePin,
  onReorder,
}: TaskGridProps) {
  const selection = useTaskSelectionContext();
  const isSelecting = useIsSelectingTasks();
  const canDrag = Boolean(onReorder) && !isSelecting;
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const { visible, remaining, showMore } = useRevealedTasks(tasks, resetKey);

  // Same algorithm (remove + insert before the target) as reorderColumns
  // in useTasksTableColumnOrder.ts, except that here the reordered list is
  // immediately sent out through onReorder. This component keeps no extra
  // order, tasks[] (from the parent) is already the source of truth.
  const handleDrop = (targetId: string) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (onReorder && draggedId && draggedId !== targetId) {
      const ids = tasks.map((t) => t.id);
      const next = ids.filter((id) => id !== draggedId);
      const targetIndex = next.indexOf(targetId);
      next.splice(targetIndex, 0, draggedId);
      onReorder(next);
    }
    setDraggedId(null);
    setDragOverId(null);
  };

  const handleDragStart = (id: string) => (e: DragEvent<HTMLDivElement>) => {
    setDraggedId(id);
    // Firefox requires a setData for the drag to even start. The value
    // itself is never read back, onDrop uses the component state (draggedId).
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (id: string) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault(); // required for onDrop to fire
    if (id !== dragOverId) setDragOverId(id);
  };

  return (
    <>
    <SelectShownCheckbox tasks={visible} className="mb-3" />
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      {visible.map((task) => (
        <div
          key={task.id}
          draggable={canDrag}
          onDragStart={handleDragStart(task.id)}
          onDragOver={handleDragOver(task.id)}
          onDrop={handleDrop(task.id)}
          onDragEnd={() => {
            setDraggedId(null);
            setDragOverId(null);
          }}
          className={`rounded-xl transition-[opacity,box-shadow] duration-[var(--duration-quick)] ease-smooth-out h-full ${canDrag ? 'cursor-grab active:cursor-grabbing' : ''} ${
            dragOverId === task.id && draggedId !== task.id
              ? 'ring-2 ring-violet-500/60'
              : ''
          } ${draggedId === task.id ? 'opacity-40' : ''}`}
        >
          <TaskCard
            task={task}
            onSelect={onSelect}
            onReschedule={onReschedule}
            onComplete={onComplete}
            isRescheduling={reschedulingId === task.id}
            areas={areas}
            onMoveArea={onMoveArea}
            onTogglePin={onTogglePin}
            isSelected={selection?.selectedIds.has(task.id)}
            onToggleSelect={selection?.toggleSelect}
          />
        </div>
      ))}
    </div>
    <ShowMoreTasksButton remaining={remaining} onClick={showMore} />
    </>
  );
}
