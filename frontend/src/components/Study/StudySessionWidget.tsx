import { useState } from 'react';
import { useStudySession } from '../../hooks/useStudySession';
import { useActiveStudySession } from '../../context/useActiveStudySession';
import { useStopSession } from '../../hooks/useStopSession';
import { requestNotifyPermission } from '../../lib/focusAlerts';
import { enterFullscreen } from '../../lib/fullscreen';
import type { TimerPlan } from '../../lib/focusTimer';
import TimerModePicker from './focus/TimerModePicker';
import StopSessionPanel from './focus/StopSessionPanel';
import DistractionButton from './focus/DistractionButton';
import FocusModeOverlay from './focus/FocusModeOverlay';
import OpenNotesLink from './focus/OpenNotesLink';
import SessionClock, { BlockFinishedSwitch } from './focus/SessionClock';
import Button from '../UI/Button';
import Select from '../UI/Select';
import Input from '../UI/Input';
import FormField from '../UI/FormField';
import LinesSkeleton from '../UI/LinesSkeleton';
import ErrorState from '../UI/ErrorState';
import { useI18n } from '../../i18n/useI18n';
import Card from '../UI/Card';
import ToggleRow from '../UI/ToggleRow';
import { isWakeLockSupported, useKeepScreenOnPref, useWakeLock } from '../../hooks/useWakeLock';
import { formatTaskDue, hasFirmDate } from '../../lib/taskReadiness';

// Short date for the task label in the dropdown (e.g. "20 Set"). timeZone
// UTC on purpose: Task.date comes from the backend as UTC midnight of the intended
// day (same convention as the rest of the app), formatting without explicit
// UTC would reintroduce the same "one day off" bug we already
// caught in the schedule (see the big comment in useSchedule.ts).
function formatTaskDate(iso: string, lang: string): string {
  return new Date(iso).toLocaleDateString(lang, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export default function StudySessionWidget() {
  const { t, lang } = useI18n();
  const {
    activeSession,
    areas,
    tasks,
    isLoading,
    isSubmitting,
    error,
    start,
  } = useStudySession();
  // The time comes from <SessionClock>: this form does not render 1x/s.
  const { timerPlan } = useActiveStudySession();
  const { keepScreenOn, setKeepScreenOn } = useKeepScreenOnPref();
  useWakeLock(keepScreenOn && Boolean(activeSession));
  const { stopSession } = useStopSession();

  const [plan, setPlan] = useState<TimerPlan | null>(null);
  const [isStopping, setIsStopping] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [taskId, setTaskId] = useState('');
  const [areaId, setAreaId] = useState('');
  const [note, setNote] = useState('');

  if (isLoading) {
    return (
      <Card>
        <LinesSkeleton lines={3} />
      </Card>
    );
  }

  const handleStart = async () => {
    // The end of block warning may come with the tab in the background: permission
    // is requested now, inside the click, which is when the browser allows it.
    if (plan) void requestNotifyPermission();
    const started = await start(
      {
        taskId: taskId || undefined,
        areaId: areaId || undefined,
        note: note.trim() || undefined,
      },
      plan,
    );
    if (!started) return;
    setTaskId('');
    setAreaId('');
    setNote('');
  };

  const taskById = new Map(tasks.map((t) => [t.id, t]));

  // Selecting a task automatically fills in its course. See
  // Rodrigo's request. Selecting a course filters the task list
  // (below) to that course; if the already chosen task is not from that
  // course, keeping it selected no longer makes sense, so
  // it is cleared.
  const handleTaskChange = (id: string) => {
    setTaskId(id);
    const task = taskById.get(id);
    if (task) setAreaId(task.areaId);
  };

  const handleAreaChange = (id: string) => {
    setAreaId(id);
    const currentTask = taskById.get(taskId);
    if (id && currentTask && currentTask.areaId !== id) {
      setTaskId('');
    }
  };

  const visibleTasks = areaId ? tasks.filter((t) => t.areaId === areaId) : tasks;

  const areaNameById = new Map(areas.map((a) => [a.id, a.name]));
  // Grouped by course (Area). task.date does NOT have to be today: studying
  // ahead for a test is the normal case, the dropdown is no longer
  // limited to "Today's Plan". No grouping when a course is already
  // selected (visibleTasks is already only from that course, a single optgroup
  // would be noise).
  const tasksByArea = new Map<string, typeof tasks>();
  const noAreaLabel = t('ui.noSubject');
  for (const task of visibleTasks) {
    const label = areaNameById.get(task.areaId) ?? noAreaLabel;
    const list = tasksByArea.get(label) ?? [];
    list.push(task);
    tasksByArea.set(label, list);
  }
  const groupLabels = [...tasksByArea.keys()].sort((a, b) =>
    a === noAreaLabel ? 1 : b === noAreaLabel ? -1 : a.localeCompare(b),
  );

  return (
    <Card className="flex flex-col">
      <h2 className="text-lg font-semibold text-white mb-4">{t('ui.studySession')}</h2>

      {error && (
        <div className="mb-4">
          <ErrorState message={error} />
        </div>
      )}

      {activeSession ? (
        <div className="flex flex-col gap-4">
          <div className="text-center py-6">
            <p className="text-4xl font-mono font-bold text-violet-400 tabular-nums">
              <SessionClock />
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              {timerPlan === null ? (
                t('ui.countingUp')
              ) : (
                <BlockFinishedSwitch
                  running={t('ui.leftOfMinutes', { count: timerPlan.focusMinutes })}
                  finished={t('ui.blockFinished')}
                />
              )}
            </p>
            <p className="mt-2 text-sm text-neutral-400">
              {activeSession.task?.title ??
                activeSession.area?.name ??
                t('ui.untitledSession')}
            </p>
            <div className="mt-2">
              <OpenNotesLink areaId={activeSession.areaId} />
            </div>
            <DistractionButton
              key={activeSession.id}
              sessionId={activeSession.id}
              initialCount={activeSession.distractionCount ?? 0}
            />
            {isWakeLockSupported() && (
              <div className="mt-3 flex justify-center text-left">
                <ToggleRow
                  variant="inline"
                  label={t('wakeLock.label')}
                  description={t('wakeLock.help')}
                  checked={keepScreenOn}
                  onChange={setKeepScreenOn}
                />
              </div>
            )}
          </div>

          {isStopping ? (
            <StopSessionPanel
              taskTitle={activeSession.task?.title ?? null}
              isSubmitting={isSubmitting}
              onCancel={() => setIsStopping(false)}
              onConfirm={async ({ markTaskDone, ...options }) => {
                if (await stopSession(options, markTaskDone, true)) setIsStopping(false);
              }}
            />
          ) : (
            <div className="flex gap-2">
              <Button variant="primary" onClick={() => setIsStopping(true)} disabled={isSubmitting} className="flex-1">
                {t('ui.stopSession')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  enterFullscreen();
                  setIsFocusMode(true);
                }}
              >
                {t('ui.focusMode')}
              </Button>
            </div>
          )}

          {isFocusMode && <FocusModeOverlay onClose={() => setIsFocusMode(false)} />}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Task and course side by side from sm up: the form was the
              tallest card in the column just by stacking two selects. */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label={t('ui.taskOptional')} htmlFor="session-task">
              <Select
                id="session-task"
                value={taskId}
                onChange={(e) => handleTaskChange(e.target.value)}
              >
                <option value="">{t('ui.noTask')}</option>
                {groupLabels.map((label) => (
                  <optgroup key={label} label={label}>
                    {(tasksByArea.get(label) ?? []).map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.title} ({hasFirmDate(task) ? formatTaskDate(task.date, lang) : formatTaskDue(task)})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </FormField>

            <FormField label={t('ui.areaOptional')} htmlFor="session-area">
              <Select
                id="session-area"
                value={areaId}
                onChange={(e) => handleAreaChange(e.target.value)}
              >
                <option value="">{t('ui.noArea')}</option>
                {areas.map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </Select>
            </FormField>
          </div>

          <FormField label={t('ui.noteOptional')} htmlFor="start-note">
            <Input
              id="start-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('ui.whatAreYouGoingTo')}
              maxLength={500}
            />
          </FormField>

          <FormField label={t('ui.timer')} htmlFor="session-timer">
            <TimerModePicker value={plan} onChange={setPlan} />
          </FormField>

          <Button
            variant="primary"
            onClick={() => void handleStart()}
            disabled={isSubmitting}
            className="w-full"
          >
            {isSubmitting ? t('ui.starting') : t('ui.startSession')}
          </Button>
        </div>
      )}
    </Card>
  );
}
