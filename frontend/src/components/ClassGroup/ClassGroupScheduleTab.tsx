import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import Card from '../UI/Card';
import ToggleRow from '../UI/ToggleRow';
import EmptyState from '../UI/EmptyState';
import ErrorState from '../UI/ErrorState';
import LinesSkeleton from '../UI/LinesSkeleton';
import { copyClassGroupSubject, getClassGroupSchedule, setClassGroupScheduleSharing } from '../../api/classGroupsService';
import { useLoadOnce } from '../../hooks/useLoadOnce';
import { useFeedback } from '../../context/useFeedback';
import { useReloadOnReturn } from '../../hooks/useReloadOnReturn';
import { useI18n } from '../../i18n/useI18n';
import { formatClock } from '../../lib/timeFormat';

interface ClassGroupScheduleTabProps {
  classGroupId: string;
}

// ClassGroup schedule: merges the next 2 weeks of classes of those who chose to
// share (off by default, not everyone has the same courses).
// Whoever has not imported the .ics yet copies from here the courses they have.
export default function ClassGroupScheduleTab({ classGroupId }: ClassGroupScheduleTabProps) {
  const { t, lang } = useI18n();
  const { notify } = useFeedback();
  const fetcher = useCallback(() => getClassGroupSchedule(classGroupId), [classGroupId]);
  const { data, isLoading, error, reload } = useLoadOnce(fetcher);
  useReloadOnReturn(reload);
  const [busy, setBusy] = useState<string | null>(null);

  const toggleSharing = async (share: boolean) => {
    setBusy('sharing');
    try {
      await setClassGroupScheduleSharing(classGroupId, share);
      reload();
    } catch {
      notify(t('classGroup.actionError'), 'error');
    } finally {
      setBusy(null);
    }
  };

  const copySubject = async (subject: string) => {
    setBusy(subject);
    try {
      const { copied } = await copyClassGroupSubject(classGroupId, subject);
      notify(t('classGroup.schedule.copied', { count: copied, subject }), 'success');
      reload();
    } catch {
      notify(t('classGroup.actionError'), 'error');
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) return <LinesSkeleton lines={4} />;
  if (error || !data) return <ErrorState message={t('classGroup.schedule.loadError')} />;

  // Grouped by day, like the weekly view of Schedule.
  const days = [...new Set(data.classes.map((c) => c.date))];

  return (
    <div className="space-y-4">
      <Card>
        <ToggleRow
          label={t('classGroup.schedule.shareLabel')}
          description={t('classGroup.schedule.shareHelp')}
          checked={data.sharing}
          disabled={busy === 'sharing'}
          onChange={(value) => void toggleSharing(value)}
          variant="inline"
        />
        <p className="mt-2 text-xs text-neutral-500">
          {t('classGroup.schedule.sharers', { count: data.sharers })}{' '}
          <Link to="/schedule" className="text-violet-400 hover:text-violet-300 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center">
            {t('classGroup.schedule.openMine')}
          </Link>
        </p>
      </Card>

      {data.classes.length === 0 ? (
        <EmptyState message={data.sharers === 0 ? t('classGroup.schedule.nobody') : t('classGroup.schedule.empty')} />
      ) : (
        days.map((day) => (
          <section key={day}>
            <h2 className="mb-2 text-sm font-semibold capitalize text-neutral-300">
              {new Date(`${day}T00:00:00Z`).toLocaleDateString(lang, {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
                timeZone: 'UTC',
              })}
            </h2>
            <ul className="space-y-2">
              {data.classes
                .filter((c) => c.date === day)
                .map((c) => (
                  <li
                    key={`${c.subject}-${c.startMinutes}`}
                    className="flex flex-wrap items-center gap-3 rounded-lg bg-neutral-900 border border-neutral-800 px-3 py-2"
                  >
                    <span className="w-24 shrink-0 tabular-nums text-sm text-neutral-400">
                      {formatClock(c.startMinutes)}-{formatClock(c.endMinutes)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-neutral-100" title={c.subject}>{c.subject}</p>
                      <p className="text-xs text-neutral-500">
                        {[c.location, t('classGroup.schedule.sharedBy', { count: c.sharedBy })].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    {c.inMine ? (
                      <span className="text-xs text-cyan-400">{t('classGroup.schedule.inMine')}</span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void copySubject(c.subject)}
                        className="text-xs font-medium text-violet-400 hover:text-violet-300 disabled:opacity-50 pointer-coarse:min-h-11"
                      >
                        {busy === c.subject ? t('common.saving') : t('classGroup.schedule.copy')}
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
