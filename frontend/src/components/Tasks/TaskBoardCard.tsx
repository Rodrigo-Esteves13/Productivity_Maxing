import { memo } from 'react';
import type { DragEvent } from 'react';
import type { Task } from '../../types/models';
import ColorDot from '../UI/ColorDot';
import PriorityBadge from '../UI/PriorityBadge';
import TagChips from '../UI/TagChips';
import TaskReadinessBadges from '../UI/TaskReadinessBadges';
import AttachmentCount from '../UI/AttachmentCount';
import SubtaskProgress from '../UI/SubtaskProgress';
import TaskSelectCheckbox from './TaskSelectCheckbox';
import { useEnumLabel } from '../../hooks/useEnumLabel';
import { useI18n } from '../../i18n/useI18n';
import { getTaskPresentation } from '../../lib/taskPresentation';

interface TaskBoardCardProps {
  task: Task;
  statuses: string[];
  isDragging: boolean;
  // False while tasks are selected.
  canDrag: boolean;
  onSelect: (task: Task) => void;
  onChangeStatus: (task: Task, status: string) => void;
  // Receives the task: the board passes a stable handler (the card memo matters).
  onDragStart: (task: Task, e: DragEvent<HTMLLIElement>) => void;
  onDragEnd: () => void;
}

// Compact board card. Dragging between columns changes the status (mouse);
// the select at the bottom does the same with keyboard or on phones, where
// native drag-and-drop does not exist.
function TaskBoardCard({
  task,
  statuses,
  isDragging,
  canDrag,
  onSelect,
  onChangeStatus,
  onDragStart,
  onDragEnd,
}: TaskBoardCardProps) {
  const { t, lang } = useI18n();
  const enumLabel = useEnumLabel();
  const { isOverdue, due } = getTaskPresentation(task, lang);

  return (
    <li
      draggable={canDrag}
      onDragStart={(e) => onDragStart(task, e)}
      onDragEnd={onDragEnd}
      className={`${canDrag ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${isDragging ? 'opacity-40' : ''}`}
    >
      {/* Clicking anywhere opens the task; for the keyboard the button is the
          title (a role="button" around the select was a button with a
          control inside). */}
      <div
        onClick={() => onSelect(task)}
        className={`rounded-lg border bg-neutral-900 p-3 transition-[border-color] duration-[var(--duration-quick)] ease-smooth-out has-[input:checked]:border-violet-500/40 has-[input:checked]:bg-violet-500/10 ${
          task.isPinned ? 'border-violet-500/40' : 'border-neutral-800 hover:border-neutral-700'
        }`}
      >
        <div className="flex items-start gap-1">
        <TaskSelectCheckbox task={task} className="-ml-2 -mt-1.5" />
        <p className="min-w-0 flex-1 break-words text-sm font-medium text-neutral-100 line-clamp-3 pointer-coarse:line-clamp-none">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(task);
            }}
            className="inline text-left hover:text-violet-200 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
          >
            <span className="pointer-coarse:line-clamp-3">{task.title}</span>
          </button>
          <SubtaskProgress subtasks={task.subtasks} className="ml-2 align-middle" />
          <AttachmentCount count={task.attachmentCount} className="ml-2 align-middle" />
        </p>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-neutral-400">
          {task.area?.colorHex && <ColorDot color={task.area.colorHex} />}
          <span className="max-w-[9rem] truncate" title={task.area?.name || t('ui.noArea2')}>{task.area?.name || t('ui.noArea2')}</span>
          <span className={isOverdue ? 'whitespace-nowrap font-medium text-red-400' : 'whitespace-nowrap'}>
            {due}
          </span>
          {task.priority && (
            <PriorityBadge priorityKey={task.priority} label={task.priorityLabel} colorHex={task.priorityColorHex} />
          )}
          <TaskReadinessBadges task={task} />
          <TagChips tags={task.tags} />
        </div>
        <select
          value={task.progressStatus}
          aria-label={t('board.moveTo', { title: task.title })}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          onChange={(e) => onChangeStatus(task, e.target.value)}
          className="mt-2 w-full cursor-pointer rounded-md border border-neutral-800 bg-neutral-950 px-2 py-1.5 text-xs text-neutral-300 focus:border-violet-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 pointer-coarse:min-h-11"
        >
          {statuses.map((status) => (
            <option key={status} value={status}>
              {enumLabel(status)}
            </option>
          ))}
        </select>
      </div>
    </li>
  );
}

// memo: in a large list, typing in a filter or changing one row no longer re-renders all the others.
export default memo(TaskBoardCard);
