import type { MouseEvent } from 'react';
import { PencilIcon, TrashIcon, UserIcon } from '../UI/Icons';
import AreaStatusBadge from './AreaStatusBadge';
import AreaOverviewBadges from './AreaOverviewBadges';
import ProgressBar from '../UI/ProgressBar';
import type { Area } from '../../types/models';
import { useAreaOverviewContext } from './areaOverviewContext';
import { formatNumber } from '../../lib/ratings';
import { useI18n } from '../../i18n/useI18n';
import IconButton from '../UI/IconButton';

interface AreaCardProps {
  area: Area;
  canManage: boolean;
  onSelect: (area: Area) => void;
  onEdit: (area: Area) => void;
  onDelete: (id: string) => void;
  // Official ones only: turns on/off for the user themselves.
  onToggleHidden?: (area: Area) => void;
  // Selection mode: shows the checkbox. Opening the details keeps working.
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (area: Area) => void;
}

const CREDITS_FRACTION_DIGITS = 1;
const AVERAGE_FRACTION_DIGITS = 1;
const PERCENT = 100;

// The controls inside the card do not open the details underneath.
const stop = (e: MouseEvent) => e.stopPropagation();

export default function AreaCard({
  area,
  canManage,
  onSelect,
  onEdit,
  onDelete,
  onToggleHidden,
  selectMode = false,
  selected = false,
  onToggleSelect,
}: AreaCardProps) {
  const { t, lang } = useI18n();
  // Optional summary (tasks, risk, teacher). Without it the card has only the basics.
  const { byAreaId, isLoading: overviewLoading, failed: overviewFailed, gradeMax } = useAreaOverviewContext();
  const overview = byAreaId.get(area.id);
  const canSelect = selectMode && Boolean(onToggleSelect);
  const teacherName = overview?.teacherName ?? null;
  const average = overview?.currentAverage ?? null;
  const showAverage = average !== null && gradeMax !== null && gradeMax > 0;

  // With the mouse the whole card responds: in selection mode it marks it, outside it
  // opens the details. For the keyboard there is still the name button.
  const handleCardClick = () => {
    if (canSelect) onToggleSelect?.(area);
    else onSelect(area);
  };

  return (
    <div
      onClick={handleCardClick}
      className={`group relative flex h-full cursor-pointer flex-col overflow-hidden rounded-xl border bg-neutral-900/50 transition-[border-color] duration-[var(--duration-quick)] ease-smooth-out in-data-[theme=light]:shadow-sm ${
        selectMode && selected ? 'border-violet-500' : 'border-neutral-800 hover:border-neutral-700'
      } ${area.isHidden ? 'border-dashed' : ''}`}
    >
      {/* Course color as a bar on the left (comes from data, hence inline).
          Turned off: only the bar fades, the text stays readable. */}
      <span
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 w-1 transition-opacity duration-[var(--duration-quick)] ease-smooth-out ${
          area.isHidden ? 'opacity-40' : ''
        }`}
        style={{ backgroundColor: area.colorHex }}
      />

      <div className="flex h-full flex-col gap-3 py-4 pl-5 pr-3">
        <div className="flex items-start gap-2">
          {canSelect && (
            // 40px touch target (-m-3 p-3), 44px on touch screens.
            <label onClick={stop} className="-my-3 -ml-3 -mr-1 flex shrink-0 cursor-pointer items-center p-3 pointer-coarse:p-3.5">
              <input
                type="checkbox"
                checked={selected}
                onChange={() => onToggleSelect?.(area)}
                aria-label={t('areas.select.cardLabel', { name: area.name })}
                className="h-4 w-4 cursor-pointer accent-violet-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
              />
            </label>
          )}
          <div className="min-w-0 flex-1">
            {/* button and not a div with onClick: with the keyboard the area details
                did not open at all. */}
            <h3 className="line-clamp-2 text-base font-medium leading-snug text-white">
              <button
                type="button"
                onClick={(e) => {
                  stop(e);
                  onSelect(area);
                }}
                title={t('ui.viewDetails')}
                className="rounded text-left pointer-coarse:min-h-11 pointer-coarse:min-w-11 transition-colors duration-[var(--duration-quick)] hover:text-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
              >
                {area.name}
              </button>
            </h3>
            {teacherName && (
              <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-neutral-500">
                <UserIcon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span className="sr-only">{t('teacher.label')}: </span>
                <span className="truncate" title={teacherName}>{teacherName}</span>
              </p>
            )}
          </div>

          {area.isOfficial && onToggleHidden && (
            <button
              type="button"
              role="switch"
              aria-checked={!area.isHidden}
              aria-label={t(area.isHidden ? 'areas.card.switchOff' : 'areas.card.switchOn', { name: area.name })}
              title={area.isHidden ? t('ui.offHiddenFromYourLists') : t('ui.onClickToHideFrom')}
              onClick={(e) => {
                stop(e);
                onToggleHidden(area);
              }}
              // before: enlarges the target to 40px of height (44px on touch screens) without changing the design.
              className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors duration-[var(--duration-fast)] ease-smooth-out before:absolute before:-inset-x-1.5 before:-inset-y-2.5 pointer-coarse:before:-inset-y-3 before:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 ${
                area.isHidden ? 'bg-neutral-600 ring-1 ring-inset ring-neutral-500' : 'bg-violet-600'
              }`}
            >
              <span
                className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm ring-1 ring-black/10 transition-transform duration-[var(--duration-fast)] ease-smooth-out ${
                  area.isHidden ? 'translate-x-0' : 'translate-x-4'
                }`}
              />
            </button>
          )}
        </div>

        <AreaOverviewBadges item={overview} isLoading={overviewLoading} failed={overviewFailed} />

        {showAverage && (
          <div className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-xs text-neutral-500">
              <span>{t('courseRisk.field.average')}</span>
              <span className="tabular-nums text-neutral-300">
                {formatNumber(average, lang, AVERAGE_FRACTION_DIGITS)}
                <span className="text-neutral-500"> / {formatNumber(gradeMax, lang, 0)}</span>
              </span>
            </div>
            <ProgressBar percent={(average / gradeMax) * PERCENT} thickness="sm" />
          </div>
        )}

        <div className="mt-auto flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <AreaStatusBadge area={area} />
            {area.credits !== null && area.credits > 0 && (
              <span className="shrink-0 rounded-full border border-neutral-700 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide tabular-nums text-neutral-400">
                {t('areas.card.credits', { count: formatNumber(area.credits, lang, CREDITS_FRACTION_DIGITS) })}
              </span>
            )}
          </div>

          {canManage && (
            // With a mouse: they appear on hover or focus. On touch screens they are always visible.
            <div
              onClick={stop}
              className="-my-1.5 -mr-1 flex shrink-0 items-center transition-opacity duration-[var(--duration-quick)] ease-smooth-out pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100"
            >
              <IconButton label={t('ui.editArea')} onClick={() => onEdit(area)} className="h-10 w-10 pointer-coarse:h-11 pointer-coarse:w-11">
                <PencilIcon />
              </IconButton>
              <IconButton label={t('ui.deleteArea')} tone="danger" onClick={() => onDelete(area.id)} className="h-10 w-10 pointer-coarse:h-11 pointer-coarse:w-11">
                <TrashIcon />
              </IconButton>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
