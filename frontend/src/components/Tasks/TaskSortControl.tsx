import type { TaskSortMode } from '../../hooks/useTaskSortMode';
import { GripVerticalIcon, CalendarIcon, FlagIcon } from '../UI/Icons';
import SegmentedControl from '../UI/SegmentedControl';
import SortDirectionButton from '../UI/SortDirectionButton';
import type { SortDirection } from '../../lib/sortDirection';
import type { SegmentedOption } from '../UI/SegmentedControl';
import { useI18n } from '../../i18n/useI18n';

interface TaskSortControlProps {
  sortMode: TaskSortMode;
  onChange: (mode: TaskSortMode) => void;
  direction: SortDirection;
  onToggleDirection: () => void;
}

// Direction button text for each mode. 'manual' does not use direction.
const DIRECTION_LABELS: Record<Exclude<TaskSortMode, 'manual'>, { asc: string; desc: string }> = {
  date: { asc: 'ui.sortNearestFirst', desc: 'ui.sortFurthestFirst' },
  priority: { asc: 'ui.sortHighestFirst', desc: 'ui.sortLowestFirst' },
};

const OPTIONS: SegmentedOption<TaskSortMode>[] = [
  { value: 'manual', label: 'ui.sortManual', icon: GripVerticalIcon },
  { value: 'date', label: 'ui.sortDate', icon: CalendarIcon },
  { value: 'priority', label: 'ui.sortPriority', icon: FlagIcon },
];

// Pinned always stays fixed at the top in any mode (see Tasks.tsx),
// this only decides the order of the rest. Drag-and-drop is only active
// in "Manual" (see TaskGrid: draggable = !!onReorder), in the other two
// the order is always derived from a field, so dragging would make no
// sense.
export default function TaskSortControl({ sortMode, onChange, direction, onToggleDirection }: TaskSortControlProps) {
  const { t } = useI18n();
  const options = OPTIONS.map((option) => ({ ...option, label: t(option.label) }));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedControl options={options} value={sortMode} onChange={onChange} />
      {sortMode !== 'manual' && (
        <SortDirectionButton
          direction={direction}
          onToggle={onToggleDirection}
          ascLabel={t(DIRECTION_LABELS[sortMode].asc)}
          descLabel={t(DIRECTION_LABELS[sortMode].desc)}
        />
      )}
    </div>
  );
}
