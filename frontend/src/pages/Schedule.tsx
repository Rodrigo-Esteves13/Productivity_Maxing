import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import ActionButton from '../components/UI/ActionButton';
import SegmentedControl, { type SegmentedOption } from '../components/UI/SegmentedControl';
import WeekGrid from '../components/Schedule/WeekGrid';
import AttendanceCard from '../components/Schedule/AttendanceCard';
import StudyVsClassCard from '../components/Schedule/StudyVsClassCard';
import MonthGrid from '../components/Schedule/MonthGrid';
import ImportScheduleModal from '../components/Schedule/ImportScheduleModal';
import StudyPlanCard from '../components/Study/StudyPlanCard';
import CommitmentsCard from '../components/Schedule/CommitmentsCard';
import ScheduleChangesCard from '../components/Schedule/ScheduleChangesCard';
import ScheduleSyncCard from '../components/Schedule/ScheduleSyncCard';
import CalendarFeedCard from '../components/Schedule/CalendarFeedCard';
import ClassFormModal from '../components/Schedule/ClassFormModal';
import type { ClassOccurrence } from '../types/models';
import { PlusIcon, UploadIcon } from '../components/UI/Icons';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { SCHEDULE_VIEWS, isScheduleView, useScheduleView, type ScheduleView } from '../hooks/useScheduleView';
import { useScheduleTasks } from '../hooks/useScheduleTasks';
import { todayUtcAnchored } from '../lib/weekDates';
import * as bus from '../lib/bus';
import { useI18n } from '../i18n/useI18n';

// ?view=month (or week) comes from the Ctrl+K palette.
const VIEW_PARAM = 'view';
// ?add=class (Ctrl+K palette) opens the new class form.
const ADD_PARAM = 'add';
const ADD_CLASS_VALUE = 'class';
const VIEW_LABEL_KEY: Record<ScheduleView, string> = {
  week: 'schedule.view.week',
  month: 'schedule.view.month',
};

export default function Schedule() {
  const { t } = useI18n();
  useDocumentTitle(t('nav.schedule'));
  const [isImportOpen, setIsImportOpen] = useState(false);
  // undefined = closed, null = new class, object = edit that class.
  const [classForm, setClassForm] = useState<ClassOccurrence | null | undefined>(undefined);
  const { view, setView } = useScheduleView();
  // Day the view opened next should show: today, or the day
  // clicked in the month view (opens that week).
  const [anchorDate, setAnchorDate] = useState(todayUtcAnchored);
  const [searchParams, setSearchParams] = useSearchParams();
  const viewParam = searchParams.get(VIEW_PARAM);

  useEffect(() => {
    if (!isScheduleView(viewParam)) return;
    setView(viewParam);
    // Removes the parameter so it does not fight the Week/Month button later.
    setSearchParams(
      (params) => {
        params.delete(VIEW_PARAM);
        return params;
      },
      { replace: true },
    );
  }, [viewParam, setView, setSearchParams]);

  const addClassRequested = searchParams.get(ADD_PARAM) === ADD_CLASS_VALUE;
  useEffect(() => {
    if (!addClassRequested) return;
    setClassForm(null);
    setSearchParams(
      (params) => {
        params.delete(ADD_PARAM);
        return params;
      },
      { replace: true },
    );
  }, [addClassRequested, setSearchParams]);

  const openWeek = useCallback(
    (date: Date) => {
      setAnchorDate(date);
      setView('week');
    },
    [setView],
  );

  // Task deadlines for both views: switching Week/Month does not repeat the
  // request. It only retries on view switch if it had failed.
  const scheduleTasks = useScheduleTasks();
  const changeView = (next: ScheduleView) => {
    if (scheduleTasks.error) scheduleTasks.reload();
    setView(next);
  };

  const viewOptions: SegmentedOption<ScheduleView>[] = SCHEDULE_VIEWS.map((value) => ({
    value,
    label: t(VIEW_LABEL_KEY[value]),
  }));
  const viewToggle = <SegmentedControl size="sm" options={viewOptions} value={view} onChange={changeView} />;
  // Incremented on each import or timetable change: the grid and the cards
  // that depend on it refetch (see the comment in WeekGrid.tsx).
  const [scheduleVersion, setScheduleVersion] = useState(0);
  // Goes up on each class cancelled (or undone): the grid already shows the
  // result, only the cards that count class hours refetch.
  const [cancellationVersion, setCancellationVersion] = useState(0);
  const classHoursVersion = scheduleVersion + cancellationVersion;
  // Goes up on each attendance marked in the grid (the summary refetches).
  const [attendanceVersion, setAttendanceVersion] = useState(0);
  const handleAttendanceChanged = useCallback(() => setAttendanceVersion((v) => v + 1), []);

  // Any change (shift, place, import): redraws the grid and the plan AND
  // asks whether Google Calendar should be updated (the modal only opens if
  // it is connected and there are differences).
  const handleScheduleChanged = useCallback(() => {
    setScheduleVersion((v) => v + 1);
    bus.emit('calendar:syncReview', { force: false });
  }, []);

  const handleCancellationChanged = useCallback(() => {
    setCancellationVersion((v) => v + 1);
    bus.emit('calendar:syncReview', { force: false });
  }, []);

  return (
    <PageLayout>
      <PageHeader
        title={t('ui.schedule')}
        description={t('ui.yourClassTimetableImportedFrom')}
        action={
          <div className="flex flex-wrap gap-2">
            <ActionButton onClick={() => setClassForm(null)} className="flex items-center gap-2">
              <PlusIcon aria-hidden="true" />
              {t('ux4sched.class.add')}
            </ActionButton>
            <ActionButton onClick={() => setIsImportOpen(true)} className="flex items-center gap-2">
              <UploadIcon />
              {t('ui.importIcs')}
            </ActionButton>
          </div>
        }
      />

      {/* The week takes the full width: inside 2/3 of the page each day
          got ~100px and the course names broke letter by letter. */}
      <div className="space-y-6">
        {view === 'week' ? (
          <WeekGrid
            refreshKey={scheduleVersion}
            initialDate={anchorDate}
            viewToggle={viewToggle}
            onAttendanceChanged={handleAttendanceChanged}
            onScheduleChanged={handleScheduleChanged}
            onCancellationChanged={handleCancellationChanged}
            tasks={scheduleTasks.tasks}
            onEditClass={setClassForm}
          />
        ) : (
          <MonthGrid
            refreshKey={scheduleVersion}
            initialDate={anchorDate}
            viewToggle={viewToggle}
            onOpenWeek={openWeek}
            scheduleTasks={scheduleTasks}
          />
        )}
        {/* Two columns with similar weights, so neither ends much earlier
            than the other: the left one (wide) has what is edited (study plan
            and commitments); the right one has what is checked at a glance
            (attendance, study vs classes) and the calendar connections, which are
            configuration (touched once). */}
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <StudyPlanCard refreshKey={classHoursVersion} />
            <CommitmentsCard onChanged={handleScheduleChanged} />
            <ScheduleChangesCard refreshKey={scheduleVersion} onChanged={handleScheduleChanged} />
          </div>
          <div className="space-y-6">
            <AttendanceCard refreshKey={scheduleVersion + attendanceVersion} />
            <StudyVsClassCard refreshKey={classHoursVersion} />
            <ScheduleSyncCard />
            <CalendarFeedCard />
          </div>
        </div>
      </div>

      {classForm !== undefined && (
        <ClassFormModal
          key={classForm?.id ?? 'new'}
          occurrence={classForm}
          onClose={() => setClassForm(undefined)}
          onChanged={handleScheduleChanged}
        />
      )}

      <ImportScheduleModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        onImported={handleScheduleChanged}
      />
    </PageLayout>
  );
}
