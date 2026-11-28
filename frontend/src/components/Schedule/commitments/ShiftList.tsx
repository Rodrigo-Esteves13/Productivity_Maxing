import { useMemo, useState } from 'react';
import ShiftRow from './ShiftRow';
import { orderShiftsByOccurrence } from '../../../lib/shiftOrder';
import { todayUtcAnchored } from '../../../lib/weekDates';
import type { Commitment, CreateWorkShiftInput, UpdateWorkShiftInput, WorkShift } from '../../../types/models';
import { useI18n } from '../../../i18n/useI18n';

interface ShiftListProps {
  shifts: WorkShift[];
  // Fixed days off of the place these shifts belong to (empty on loose events).
  daysOff?: number[];
  isSaving: boolean;
  onEdit: (id: string, changes: UpdateWorkShiftInput) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  onReplicate?: (shifts: CreateWorkShiftInput[]) => Promise<boolean>;
  moveTargets?: Commitment[];
  // Shows the title (label) of each shift; used in events, where the title is what matters.
  showTitle?: boolean;
  className?: string;
}

// List of shifts by order of occurrence. Past one-offs
// are hidden (archived) behind "Show past", so the list does not
// fill with things that already happened.
export default function ShiftList({
  shifts,
  daysOff = [],
  isSaving,
  onEdit,
  onDelete,
  onReplicate,
  moveTargets,
  showTitle = false,
  className = '',
}: ShiftListProps) {
  const { t } = useI18n();
  const [showPast, setShowPast] = useState(false);
  const { upcoming, past } = useMemo(() => orderShiftsByOccurrence(shifts, todayUtcAnchored()), [shifts]);

  const renderRow = (shift: WorkShift) => (
    <ShiftRow
      key={shift.id}
      shift={shift}
      daysOff={daysOff}
      isSaving={isSaving}
      onEdit={onEdit}
      onDelete={onDelete}
      onReplicate={onReplicate}
      moveTargets={moveTargets}
      showTitle={showTitle}
    />
  );

  if (upcoming.length === 0 && past.length === 0) return null;

  return (
    <div className={className}>
      {upcoming.length > 0 && <ul className="space-y-1.5">{upcoming.map(renderRow)}</ul>}
      {upcoming.length === 0 && <p className="text-xs text-neutral-500">{t('ui.nothingComingUp')}</p>}

      {past.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showPast}
            onClick={() => setShowPast((open) => !open)}
            className="pointer-coarse:min-h-11 pointer-coarse:min-w-11 mt-2 text-xs text-neutral-500 hover:text-neutral-300"
          >
            {showPast ? t('ui.hidePast') : t('ui.showPastCount', { count: past.length })}
          </button>
          {showPast && <ul className="mt-1.5 space-y-1.5 opacity-60">{past.map(renderRow)}</ul>}
        </>
      )}
    </div>
  );
}
