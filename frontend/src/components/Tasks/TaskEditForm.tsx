import { useCallback, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { collectTags } from '../../lib/taskTags';
import type { Task, TaskTypeOption, AcademicTaskTypeOption, PriorityOption, TaskFormSubmission } from '../../types/models';
import TaskFormFields, { type TaskFormFieldValues } from './TaskFormFields';
import DayLoadHint from './DayLoadHint';
import { openBlockerOptions } from '../../lib/taskBlockers';
import RecurrenceFields from './RecurrenceFields';
import { recurrenceFromTask, recurrencePayload, type RecurrenceValue } from '../../lib/recurrence';
import FormError from '../UI/FormError';
import Button from '../UI/Button';
import { buildTaskPayload } from '../../utils/taskPayload';
import { DEFAULT_DATE_CERTAINTY } from '../../lib/taskReadiness';
import { getApiMessage } from '../../lib/httpError';
import { useI18n } from '../../i18n/useI18n';

interface AreaOption {
  id: string;
  name: string;
  defaultTaskType: string | null;
}

interface TaskEditFormProps {
  task: Task;
  onSubmit: (data: TaskFormSubmission) => Promise<unknown>;
  onCancel: () => void;
  areas: AreaOption[];
  taskTypes: TaskTypeOption[];
  academicTaskTypes: AcademicTaskTypeOption[];
  difficulties: string[];
  priorities: PriorityOption[];
  progressStatuses: string[];
  existingTasks?: Task[];
}

function buildInitialValues(task: Task): TaskFormFieldValues {
  const taskDate = new Date(task.date);
  // Same signal the backend uses (CalendarService.toGoogleEvent): a task
  // without a time is stored at exact UTC midnight.
  const hasTime =
    taskDate.getUTCHours() !== 0 ||
    taskDate.getUTCMinutes() !== 0 ||
    taskDate.getUTCSeconds() !== 0;
  const pad = (n: number) => String(n).padStart(2, '0');

  return {
    title: task.title,
    // With time: derives the day from the local components (so as not to
    // misalign with the local time shown next). Without time: keeps the
    // old behavior, reading the date directly from the ISO in UTC.
    date: hasTime
      ? `${taskDate.getFullYear()}-${pad(taskDate.getMonth() + 1)}-${pad(taskDate.getDate())}`
      : task.date.split('T')[0],
    type: task.type,
    academicType: task.academicType ?? '',
    difficulty: task.difficulty,
    effort: task.effort ?? '',
    dateCertainty: task.dateCertainty ?? DEFAULT_DATE_CERTAINTY,
    isBlocked: task.isBlocked ?? false,
    blockedByTaskId: task.blockedByTaskId ?? '',
    // Stored at UTC midnight of the day: the day is the date part of the ISO.
    availableFrom: task.availableFrom ? task.availableFrom.split('T')[0] : '',
    submissionDate: task.submissionDate ? task.submissionDate.split('T')[0] : '',
    // task.priority may be null (see comment on priorityId in
    // schema.prisma, it is optional). '' honestly represents
    // "no priority set", instead of forcing a choice the user
    // never made.
    priority: task.priority ?? '',
    progressStatus: task.progressStatus,
    areaId: task.areaId,
    topics: task.topics ?? '',
    notes: task.notes ?? '',
    tags: task.tags ?? [],
    referenceLink: task.referenceLink ?? '',
    targetGrade: task.targetGrade != null ? String(task.targetGrade) : '',
    weightPercentage: task.weightPercentage != null ? String(task.weightPercentage) : '',
    estimatedMinutes: task.estimatedMinutes != null ? String(task.estimatedMinutes) : '',
    realGrade: task.realGrade != null ? String(task.realGrade) : '',
    recalledStudyMinutes: task.recalledStudyMinutes != null ? String(task.recalledStudyMinutes) : '',
    isPinned: task.isPinned,
    // Prechecked if the task already has an event. Unchecking and saving removes it
    // (see handleUpdateTask in useTasksPage.ts).
    syncToCalendar: !!task.googleCalendarEventId,
    calendarTime: hasTime ? `${pad(taskDate.getHours())}:${pad(taskDate.getMinutes())}` : '',
    calendarDurationMinutes: String(task.calendarDurationMinutes ?? 60),
  };
}

export default function TaskEditForm({
  task,
  onSubmit,
  onCancel,
  areas,
  taskTypes,
  academicTaskTypes,
  difficulties,
  priorities,
  progressStatuses,
  existingTasks = [],
}: TaskEditFormProps) {
  const { t } = useI18n();
  const initialValues = useMemo(() => buildInitialValues(task), [task]);
  const [formData, setFormData] = useState<TaskFormFieldValues>(initialValues);
  const [recurrence, setRecurrence] = useState<RecurrenceValue>(() => recurrenceFromTask(task));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const blockerOptions = useMemo(() => openBlockerOptions(existingTasks, task.id), [existingTasks, task.id]);
  const tagSuggestions = useMemo(() => collectTags(existingTasks), [existingTasks]);

  const updateField = useCallback((field: keyof TaskFormFieldValues, value: string | boolean | string[]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  }, []);

  const handleSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      setError('');

      if (!formData.areaId) {
        setError(t('ui.pleaseSelectAnArea'));
        return;
      }

      setIsSubmitting(true);
      try {
        const payload = buildTaskPayload(formData, { includeRealGrade: true });

        await onSubmit({ ...payload, ...recurrencePayload(recurrence, true) });
      } catch (err: unknown) {
        setError(getApiMessage(err, t('ui.errorUpdatingTask')));
      } finally {
        setIsSubmitting(false);
      }
    },
    [formData, onSubmit, recurrence, t]
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <FormError message={error} />}

      <TaskFormFields
        idPrefix="edit-task"
        values={formData}
        onChange={updateField}
        taskId={task.id}
        blockerOptions={blockerOptions}
        areas={areas}
        taskTypes={taskTypes}
        academicTaskTypes={academicTaskTypes}
        difficulties={difficulties}
        priorities={priorities}
        progressStatuses={progressStatuses}
        showRealGrade
        showProgressStatus
        tagSuggestions={tagSuggestions}
      />

      <DayLoadHint
        date={formData.date}
        tasks={existingTasks}
        excludeTaskId={task.id}
        onPickDate={(value) => updateField('date', value)}
      />

      <RecurrenceFields idPrefix="edit-task" value={recurrence} onChange={setRecurrence} />

      <div className="pt-4 flex justify-end gap-3 border-t border-neutral-800">
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('ui.cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting ? t('common.saving') : t('ui.saveChanges')}
        </Button>
      </div>
    </form>
  );
}
