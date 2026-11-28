import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarIcon, CheckIcon } from '../UI/Icons';
import { syncTaskToCalendar, unsyncTaskFromCalendar } from '../../api/calendarService';
import { useCalendarStatus } from '../../hooks/useCalendarStatus';
import type { Task } from '../../types/models';
import { useI18n } from '../../i18n/useI18n';

interface CalendarSyncButtonProps {
  task: Task;
}

export default function CalendarSyncButton({ task }: CalendarSyncButtonProps) {
  const { t } = useI18n();
  const connected = useCalendarStatus();
  const [eventId, setEventId] = useState<string | null>(task.googleCalendarEventId);
  const [isLoading, setIsLoading] = useState(false);

  // Checking whether the Google account is connected. Shows nothing while
  // it does not know, so the button does not "flicker" between states.
  if (connected === null) return null;

  if (!connected) {
    return (
      <Link
        to="/profile"
        title={t('ui.connectGoogleCalendarInYour')}
        onClick={(e) => e.stopPropagation()}
        className="pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center flex items-center text-neutral-500 hover:text-neutral-400 transition-colors"
      >
        <CalendarIcon width={14} height={14} />
      </Link>
    );
  }

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isLoading) return;
    setIsLoading(true);
    try {
      if (eventId) {
        await unsyncTaskFromCalendar(task.id);
        setEventId(null);
      } else {
        const res = await syncTaskToCalendar(task.id);
        setEventId(res.googleCalendarEventId);
      }
    } catch {
      // Silent failure on the button. The error stays in the backend terminal;
      // the user only sees the button not changing state.
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <button
      onClick={handleClick}
      disabled={isLoading}
      title={eventId ? t('ui.removeFromGoogleCalendar') : t('ui.addToGoogleCalendar')}
      className={`pointer-coarse:min-h-11 pointer-coarse:min-w-11 pointer-coarse:justify-center flex items-center gap-1 text-[11px] px-2 py-1 rounded-md border transition-colors disabled:opacity-50 ${
        eventId
          ? 'border-cyan-800 text-cyan-400 bg-cyan-900/30'
          : 'border-neutral-700 text-neutral-400 hover:border-violet-700 hover:text-violet-300'
      }`}
    >
      {eventId ? <CheckIcon width={12} height={12} /> : <CalendarIcon width={12} height={12} />}
      {eventId ? t('ui.synced') : t('ui.sync')}
    </button>
  );
}
