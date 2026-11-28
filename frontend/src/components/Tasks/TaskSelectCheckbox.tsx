import type { Task } from '../../types/models';
import { useTaskSelectionContext } from '../../context/taskSelectionContext';
import { useI18n } from '../../i18n/useI18n';

interface TaskSelectCheckboxProps {
  task: Task;
  className?: string;
}

// Checkbox of one task in the board, matrix and timeline. It reads the context
// itself, so the memoized cards around it do not re-render on each selection.
export default function TaskSelectCheckbox({ task, className = '' }: TaskSelectCheckboxProps) {
  const { t } = useI18n();
  const selection = useTaskSelectionContext();
  if (!selection) return null;
  return (
    // 44px target on touch screens; the click does not open the task.
    <label
      onClick={(e) => e.stopPropagation()}
      className={`print-hide flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center pointer-coarse:h-11 pointer-coarse:w-11 ${className}`}
    >
      <input
        type="checkbox"
        checked={selection.selectedIds.has(task.id)}
        onChange={() => selection.toggleSelect(task.id)}
        className="h-4 w-4 cursor-pointer accent-violet-500"
        aria-label={t('ui.selectTaskNamed', { title: task.title })}
      />
    </label>
  );
}
