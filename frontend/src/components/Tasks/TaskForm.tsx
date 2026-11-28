import { useMemo, useState, type SyntheticEvent } from 'react';
import TaskFormFields, { type TaskFormFieldValues } from './TaskFormFields';
import FormError from '../UI/FormError';
import Button from '../UI/Button';
import { buildTaskPayload } from '../../utils/taskPayload';
import { DEFAULT_DATE_CERTAINTY } from '../../lib/taskReadiness';
import { getApiMessage } from '../../lib/httpError';
import type { Task, TaskTypeOption, AcademicTaskTypeOption, PriorityOption, TaskFormSubmission } from '../../types/models';
import DayLoadHint from './DayLoadHint';
import { openBlockerOptions } from '../../lib/taskBlockers';
import DifficultySuggestionHint from './DifficultySuggestionHint';
import AreaSuggestionHint from './AreaSuggestionHint';
import { MIN_TOPICS_FOR_SUGGESTION, mergeStepsIntoChecklist, topicsToSteps } from '../../lib/checklistFromTopics';
import RecurrenceFields from './RecurrenceFields';
import TaskTemplatePicker from './TaskTemplatePicker';
import { pickTemplateFields, templateFieldsFor, type TaskTemplate } from '../../lib/taskTemplates';
import { EMPTY_RECURRENCE, recurrencePayload, type RecurrenceValue } from '../../lib/recurrence';
import { collectTags } from '../../lib/taskTags';
import { todayKey } from '../../lib/dateKey';
import { useI18n } from '../../i18n/useI18n';
import { openLinkOnModClick } from '../../lib/ctrlClickLink';

const DEFAULT_PROGRESS_STATUS = 'ON_TRACK';

interface AreaOption {
  id: string;
  name: string;
  defaultTaskType: string | null;
}

interface TaskFormProps {
  onSubmit: (data: TaskFormSubmission) => Promise<unknown>;
  onCancel: () => void;
  areas: AreaOption[];
  taskTypes: TaskTypeOption[];
  academicTaskTypes: AcademicTaskTypeOption[];
  difficulties: string[];
  priorities: PriorityOption[];
  progressStatuses: string[];
  // Existing tasks: only used for the busy day/week warning.
  existingTasks?: Task[];
}

export default function TaskForm({
  onSubmit,
  onCancel,
  areas,
  taskTypes,
  academicTaskTypes,
  difficulties,
  priorities,
  progressStatuses,
  existingTasks = [],
}: TaskFormProps) {
  const { t } = useI18n();
  const [isSubmitting, setIsSubmitting] = useState(false);
  // Initial checklist: one step per line (optional).
  const [checklistText, setChecklistText] = useState('');
  const [recurrence, setRecurrence] = useState<RecurrenceValue>(EMPTY_RECURRENCE);
  const [error, setError] = useState('');

  const [formData, setFormData] = useState<TaskFormFieldValues>({
    title: '',
    date: todayKey(),
    // No preselected type: picking taskTypes[0] by default made
    // "Academic" (order 1 in the seed) active in Areas without an associated
    // type (e.g. hobbies), showing the academic fields by mistake.
    // Only filled when the Area defines it, or when the user
    // chooses manually.
    type: '',
    academicType: '',
    difficulty: difficulties[0] || '',
    effort: '',
    dateCertainty: DEFAULT_DATE_CERTAINTY,
    isBlocked: false,
    blockedByTaskId: '',
    availableFrom: '',
    submissionDate: '',
    // priorities[0] (not fixed 'MEDIUM'). Priority became a
    // catalog managed by the admin in /task-types, the 'MEDIUM' key of the initial
    // seed may no longer exist if they rename/delete it. priorities
    // already comes sorted by `order` from the backend, so [0] is always "the
    // first of the list as the admin configured it", the same logic already
    // applied to difficulties[0] above.
    priority: priorities[0]?.key || '',
    areaId: '',
    topics: '',
    referenceLink: '',
    notes: '',
    tags: [],
    targetGrade: '',
    weightPercentage: '',
    estimatedMinutes: '',
    recalledStudyMinutes: '',
    isPinned: false,
    // New task starts "On track" when that option exists in the catalog.
    progressStatus: progressStatuses.includes(DEFAULT_PROGRESS_STATUS)
      ? DEFAULT_PROGRESS_STATUS
      : (progressStatuses[0] ?? ''),
    // A new task never has an event yet. It is up to the user
    // to check the checkbox, it does not come prechecked.
    syncToCalendar: false,
    calendarTime: '',
    calendarDurationMinutes: '60',
  });

  const topicSteps = useMemo(() => topicsToSteps(formData.topics), [formData.topics]);
  const blockerOptions = useMemo(() => openBlockerOptions(existingTasks), [existingTasks]);
  const tagSuggestions = useMemo(() => collectTags(existingTasks), [existingTasks]);

  const updateField = (field: keyof TaskFormFieldValues, value: string | boolean | string[]) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  // Template: applies the saved fields on top (the date stays the chosen one).
  const applyTemplate = (template: TaskTemplate) => {
    const fields = templateFieldsFor(template, new Set(areas.map((a) => a.id)));
    setFormData((prev) => ({ ...prev, ...fields }));
    setChecklistText(template.checklist);
    setRecurrence({ ...EMPTY_RECURRENCE, ...template.recurrence });
  };

  const buildTemplateDraft = (name: string): Omit<TaskTemplate, 'id'> => ({
    name,
    fields: pickTemplateFields({ ...formData }),
    checklist: checklistText,
    recurrence: { frequency: recurrence.frequency, interval: recurrence.interval },
  });

  const handleSubmit = async (e: SyntheticEvent) => {
    e.preventDefault();
    setError('');

    if (!formData.areaId) {
      setError(t('ui.pleaseSelectAnArea'));
      return;
    }

    if (!formData.type) {
      setError(t('ui.pleaseSelectAType'));
      return;
    }

    setIsSubmitting(true);

    try {
      // Data processing for the backend
      const payload = buildTaskPayload(formData);
      const subtasks = checklistText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .slice(0, 100)
        .map((line) => line.slice(0, 200));

      const withRecurrence = { ...payload, ...recurrencePayload(recurrence, false) };
      await onSubmit(subtasks.length > 0 ? { ...withRecurrence, subtasks } : withRecurrence);
    } catch (err: unknown) {
      setError(getApiMessage(err, t('ui.errorCreatingTask')));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <FormError message={error} />}

      <TaskTemplatePicker onApply={applyTemplate} buildDraft={buildTemplateDraft} suggestedName={formData.title} />

      <TaskFormFields
        blockerOptions={blockerOptions}
        idPrefix="create-task"
        values={formData}
        onChange={updateField}
        areas={areas}
        taskTypes={taskTypes}
        academicTaskTypes={academicTaskTypes}
        difficulties={difficulties}
        priorities={priorities}
        progressStatuses={progressStatuses}
        showProgressStatus
        tagSuggestions={tagSuggestions}
      />

      <DayLoadHint
        date={formData.date}
        tasks={existingTasks}
        onPickDate={(value) => setFormData((prev) => ({ ...prev, date: value }))}
      />

      <AreaSuggestionHint
        title={formData.title}
        areas={areas}
        tasks={existingTasks}
        currentAreaId={formData.areaId}
        onApply={(areaId) => setFormData((prev) => ({ ...prev, areaId }))}
      />

      <DifficultySuggestionHint
        tasks={existingTasks}
        areaId={formData.areaId}
        type={formData.type}
        difficulties={difficulties}
        current={formData.difficulty}
        onApply={(value) => setFormData((prev) => ({ ...prev, difficulty: value }))}
      />

      <RecurrenceFields idPrefix="create-task" value={recurrence} onChange={setRecurrence} />

      <div>
        <label htmlFor="create-task-checklist" className="block text-sm font-medium text-neutral-300 mb-1">
          {t('ui.checklist')} <span className="text-neutral-500 font-normal">{t('ui.optionalOneStepPerLine')}</span>
        </label>
        <textarea
          onClick={openLinkOnModClick}
          id="create-task-checklist"
          value={checklistText}
          onChange={(e) => setChecklistText(e.target.value)}
          rows={3}
          placeholder={t('ui.readChapter1SolveWorksheet')}
          className="w-full rounded-lg bg-neutral-900 border border-neutral-800 px-3 py-2 text-sm text-neutral-200 placeholder-neutral-600 focus:outline-none focus:border-violet-600"
        />
        {topicSteps.length >= MIN_TOPICS_FOR_SUGGESTION && (
          <button
            type="button"
            onClick={() => setChecklistText((current) => mergeStepsIntoChecklist(current, topicSteps))}
            className="pointer-coarse:min-h-11 pointer-coarse:min-w-11 mt-1 text-xs font-semibold text-violet-300 hover:text-violet-200"
          >
            {t('checklistFromTopics.apply')}
          </button>
        )}
      </div>

      <div className="pt-4 flex justify-end gap-3 border-t border-neutral-800">
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('ui.cancel')}
        </Button>
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting ? t('common.saving') : t('ui.createTask')}
        </Button>
      </div>
    </form>
  );
}
