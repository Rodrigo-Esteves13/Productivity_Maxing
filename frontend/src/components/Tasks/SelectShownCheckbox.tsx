import type { Task } from '../../types/models';
import { useTaskSelectionContext } from '../../context/taskSelectionContext';
import { useI18n } from '../../i18n/useI18n';

interface SelectShownCheckboxProps {
  // Only the rendered tasks, never those behind "show more".
  tasks: Task[];
  // Name of a sub list (board column): icon only, the name goes in the label.
  groupName?: string;
  className?: string;
}

export default function SelectShownCheckbox({ tasks, groupName, className = '' }: SelectShownCheckboxProps) {
  const { t } = useI18n();
  const selection = useTaskSelectionContext();
  if (!selection || tasks.length === 0) return null;

  const ids = tasks.map((task) => task.id);
  const count = ids.length;
  const text = t('f7Tasks.selectShown', { count });

  return (
    <label
      className={`print-hide inline-flex min-h-8 min-w-8 cursor-pointer select-none items-center gap-2 text-sm text-neutral-400 pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${
        groupName ? 'justify-center' : ''
      } ${className}`}
    >
      <input
        type="checkbox"
        checked={ids.every((id) => selection.selectedIds.has(id))}
        onChange={() => selection.toggleSelectMany(ids)}
        aria-label={groupName ? t('f8Bulk.selectShownIn', { group: groupName, count }) : undefined}
        className="h-4 w-4 cursor-pointer accent-violet-500"
      />
      {!groupName && text}
    </label>
  );
}
