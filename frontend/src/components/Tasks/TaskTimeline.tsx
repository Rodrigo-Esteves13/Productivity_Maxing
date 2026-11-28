import { useMemo } from 'react';
import type { Task } from '../../types/models';
import { buildTimeline } from '../../lib/taskTimeline';
import { useI18n } from '../../i18n/useI18n';
import ShowMoreTasksButton from '../UI/ShowMoreTasksButton';
import { useRevealedTasks } from '../../hooks/useRevealedTasks';
import SelectShownCheckbox from './SelectShownCheckbox';
import TaskSelectCheckbox from './TaskSelectCheckbox';

interface TaskTimelineProps {
  // Already filtered and sorted by the page (archived ones, chosen order).
  tasks: Task[];
  // Changes with period, filters and order: goes back to the first rows.
  resetKey?: string;
  onSelect: (task: Task) => void;
}

const LABEL_COLUMN = 'w-40 sm:w-56 shrink-0';

// Simple Gantt: each open task is a bar from the day it opens (or today)
// to the deadline, over the next 8 weeks. The title stays in a fixed
// column and the bar area scrolls horizontally inside the card (the page
// never does).
export default function TaskTimeline({ tasks, resetKey, onSelect }: TaskTimelineProps) {
  const { t, lang } = useI18n();
  const model = useMemo(() => buildTimeline(tasks), [tasks]);
  const dayFormat = useMemo(() => new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }), [lang]);

  const { visible, remaining, showMore } = useRevealedTasks(model.rows, resetKey);

  if (model.rows.length === 0) {
    return <p className="text-sm text-neutral-400">{t('timeline.empty')}</p>;
  }

  return (
    <div className="bg-neutral-900/50 border border-neutral-800 rounded-lg overflow-x-auto">
      <div className="min-w-[640px] p-3">
        <SelectShownCheckbox tasks={visible.map((row) => row.task)} className="sticky left-3 mb-2" />
        <div className="flex">
          <div className={LABEL_COLUMN} />
          <div className="relative h-6 flex-1" aria-hidden="true">
            {model.weekStarts.map((week) => (
              <span
                key={week.leftPct}
                className="absolute text-[11px] text-neutral-500 tabular-nums"
                style={{ left: `${week.leftPct}%` }}
              >
                {dayFormat.format(week.label)}
              </span>
            ))}
          </div>
        </div>
        <ul>
          {visible.map((row) => (
            <li key={row.task.id} className="flex items-center border-t border-neutral-800/70 has-[input:checked]:bg-violet-500/10">
              <div className={`${LABEL_COLUMN} flex items-center gap-1`}>
                <TaskSelectCheckbox task={row.task} />
                <button
                  type="button"
                  onClick={() => onSelect(row.task)}
                  className="min-w-0 flex-1 truncate py-2 pr-3 text-left text-sm text-neutral-200 hover:text-white pointer-coarse:min-h-11"
                  title={row.task.title}
                >
                  {row.task.title}
                </button>
              </div>
              <div className="relative h-6 flex-1">
                {model.weekStarts.map((week) => (
                  <span
                    key={week.leftPct}
                    className="absolute top-0 h-full border-l border-neutral-800/70"
                    style={{ left: `${week.leftPct}%` }}
                    aria-hidden="true"
                  />
                ))}
                <button
                  type="button"
                  onClick={() => onSelect(row.task)}
                  aria-label={row.task.title}
                  className={`absolute top-1 h-4 rounded ${
                    row.overdue ? 'bg-red-500/80' : 'bg-violet-500/80'
                  } ${row.clippedEnd ? 'rounded-r-none' : ''} hover:brightness-125`}
                  style={{ left: `${row.leftPct}%`, width: `${row.widthPct}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
        <ShowMoreTasksButton remaining={remaining} onClick={showMore} />
        <p className="mt-2 text-xs text-neutral-500">{t('timeline.hint')}</p>
      </div>
    </div>
  );
}
