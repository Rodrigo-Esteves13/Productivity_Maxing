import { Link } from 'react-router-dom';
import { EyeIcon } from './Icons';
import { useI18n } from '../../i18n/useI18n';

// Eye: opens the task in the detail view of the Tasks page
// (/tasks?open=<id>, already supported by useTasksPage).
export default function ViewTaskButton({ taskId, title }: { taskId: string; title: string }) {
  const { t } = useI18n();
  return (
    <Link
      to={`/tasks?open=${encodeURIComponent(taskId)}`}
      onClick={(e) => e.stopPropagation()}
      // before: widens the touch target to 40px without changing the 32px design.
      className="relative inline-flex items-center justify-center h-8 w-8 rounded-md border border-neutral-700 text-neutral-400 hover:text-violet-300 hover:border-violet-700 transition-colors duration-[var(--duration-quick)] ease-smooth-out before:absolute before:-inset-1 before:content-[''] pointer-coarse:before:-inset-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 print-hide"
      aria-label={t('common.openTaskNamed', { title })}
      title={t('common.openTask')}
    >
      <EyeIcon width={14} height={14} />
    </Link>
  );
}
