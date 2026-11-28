import { useTodayPlan } from '../../../hooks/useTodayPlan';
import { useDomainKey } from '../../../hooks/useDomainVersion';
import { TASK_DOMAINS } from '../../../lib/domainEvents';
import PriorityBadge from '../../UI/PriorityBadge';
import { useI18n } from '../../../i18n/useI18n';

// Tasks due today, inside the Focus "Today" card. Before it was its own
// card that, when empty, was stretched by the masonry to the bottom of the
// column: a huge block with only "No tasks due today".
export default function DueTodayList() {
  const { t } = useI18n();
  // A task completed or deleted elsewhere leaves the list without F5.
  const tasksKey = useDomainKey(TASK_DOMAINS);
  const { tasks, isLoading, error } = useTodayPlan(tasksKey);

  if (isLoading) return null;
  if (error) return <p className="text-xs text-red-400">{error}</p>;
  if (tasks.length === 0) return <p className="text-xs text-neutral-500">{t('ui.noTasksDueToday')}</p>;

  return (
    <div>
      <p className="mb-1.5 text-xs uppercase tracking-wide text-neutral-500">{t('ui.dueToday')}</p>
      <ul className="divide-y divide-neutral-800">
        {tasks.map((task) => (
          <li key={task.id} className="flex items-center justify-between gap-3 py-1.5">
            <p className="min-w-0 truncate text-sm text-white" title={task.title}>
              {task.title}
              {task.weightPercentage != null && (
                <span className="ml-2 text-xs text-neutral-500">
                  {t('ui.ofFinalGrade', { weightPercentage: task.weightPercentage })}
                </span>
              )}
            </p>
            {task.priority && (
              <PriorityBadge priorityKey={task.priority} label={task.priorityLabel} colorHex={task.priorityColorHex} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
