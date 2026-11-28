import type { TaskTypeOption, AcademicTaskTypeOption, PriorityOption } from '../../types/models';
import { useTaskTypeLogic } from '../../hooks/useTaskTypeLogic';
import { useCalendarStatus } from '../../hooks/useCalendarStatus';
import { useDurationPrediction } from '../../hooks/useDurationPrediction';
import TitleDateAreaFields from './fields/TitleDateAreaFields';
import DifficultyTypeFields from './fields/DifficultyTypeFields';
import SubmissionDateField from './fields/SubmissionDateField';
import ReadinessFields from './fields/ReadinessFields';
import { hasFirmDate } from '../../lib/taskReadiness';
import { useI18n } from '../../i18n/useI18n';
import type { DateCertainty } from '../../types/models';
import AcademicFields from './fields/AcademicFields';
import ClassTimeSuggestionHint from './ClassTimeSuggestionHint';
import { isCalendarTimeFieldVisible } from '../../lib/calendarTimeField';
import GradingFields from './fields/GradingFields';
import TagInput from '../UI/TagInput';
import OptionalInfoFields from './fields/OptionalInfoFields';
import ProgressAndGradeFields from './fields/ProgressAndGradeFields';

interface AreaOption {
  id: string;
  name: string;
  defaultTaskType: string | null;
}

export interface TaskFormFieldValues {
  title: string;
  date: string;
  type: string;
  academicType: string;
  difficulty: string;
  // '' = effort not set (MODERATE in the backend).
  effort: string;
  dateCertainty: string;
  isBlocked: boolean;
  // '' = none; otherwise the id of the task that must be completed first.
  blockedByTaskId: string;
  // "YYYY-MM-DD" or "" (already available).
  availableFrom: string;
  // Two-phase work: submission day, "" = single phase.
  submissionDate: string;
  priority: string;
  areaId: string;
  topics: string;
  referenceLink: string;
  notes: string;
  tags: string[];
  targetGrade: string;
  weightPercentage: string;
  estimatedMinutes: string;
  realGrade?: string;
  progressStatus?: string;
  // Minutes as a string (numeric input). Empty = not set.
  recalledStudyMinutes: string;
  isPinned: boolean;
  // UI-only flags, never sent as they are to the Task endpoints (the
  // backend does not know them; forbidNonWhitelisted would reject them).
  // They are extracted/absorbed in buildTaskPayload/useTasksPage.ts before
  // calling createTask/updateTask.
  syncToCalendar: boolean;
  // "HH:MM" or "" (no time -> all-day event). Only takes effect when
  // syncToCalendar is checked.
  calendarTime: string;
  // Minutes, as a string (to fit in a <select>). Only takes effect when
  // calendarTime is filled in, all-day events do not use this.
  calendarDurationMinutes: string;
}

interface TaskFormFieldsProps {
  idPrefix: string;
  values: TaskFormFieldValues;
  onChange: (field: keyof TaskFormFieldValues, value: string | boolean | string[]) => void;
  // Only set when editing (TaskEditForm). Lets the forecast request also
  // return actualMinutes for this specific task. Absent on creation
  // (TaskForm), where the task does not exist yet.
  taskId?: string;
  areas: AreaOption[];
  taskTypes: TaskTypeOption[];
  academicTaskTypes: AcademicTaskTypeOption[];
  difficulties: string[];
  priorities: PriorityOption[];
  progressStatuses?: string[];
  showRealGrade?: boolean;
  showProgressStatus?: boolean;
  tagSuggestions?: string[];
  // Tasks that can be chosen as blocker (open ones, excluding itself).
  blockerOptions?: { id: string; title: string }[];
}

export default function TaskFormFields({
  idPrefix,
  values,
  onChange,
  taskId,
  areas,
  taskTypes,
  academicTaskTypes,
  difficulties,
  priorities,
  progressStatuses = [],
  showRealGrade = false,
  showProgressStatus = false,
  tagSuggestions,
  blockerOptions = [],
}: TaskFormFieldsProps) {
  const { isAcademic, availableAcademicTypes, selectedArea, isTypeLockedByArea, filteredAreas } =
    useTaskTypeLogic({
      type: values.type,
      areaId: values.areaId,
      areas,
      taskTypes,
      academicTaskTypes,
    });

  const { t } = useI18n();
  // Date not set yet/surprise: the field is still required (the plan needs
  // a limit), but it clearly says it is only a guess.
  const dateIsGuess = !hasFirmDate({
    dateCertainty: values.dateCertainty as DateCertainty,
  });

  // null while loading. Treated as "not connected" so the checkbox does
  // not show as available before we know for sure.
  const calendarConnected = useCalendarStatus() === true;

  const { prediction: durationPrediction, isLoading: isDurationPredictionLoading } = useDurationPrediction({
    type: values.type,
    academicType: values.academicType,
    difficulty: values.difficulty,
    weightPercentage: values.weightPercentage,
    taskId,
    areaId: values.areaId,
  });

  return (
    <>
      <TitleDateAreaFields
        idPrefix={idPrefix}
        title={values.title}
        date={values.date}
        areaId={values.areaId}
        areas={filteredAreas}
        dateLabel={dateIsGuess ? t('readiness.dateGuess') : undefined}
        onTitleChange={(v) => onChange('title', v)}
        onDateChange={(v) => onChange('date', v)}
        onAreaChange={(areaId, defaultTaskType) => {
          onChange('areaId', areaId);
          if (defaultTaskType) {
            // Area with an associated type (e.g. "CDR" -> Académico): the Type
            // becomes automatic, not a manual choice.
            onChange('type', defaultTaskType);
            onChange('academicType', '');
          }
        }}
      />

      {/* Submission before the presentation: only with a set date (with a
          guess there is no "on time" to ask about). */}
      {!dateIsGuess && (
        <SubmissionDateField
          idPrefix={idPrefix}
          submissionDate={values.submissionDate}
          presentationDate={values.date}
          onChange={(v) => onChange('submissionDate', v)}
        />
      )}

      <DifficultyTypeFields
        idPrefix={idPrefix}
        difficulty={values.difficulty}
        priority={values.priority}
        type={values.type}
        difficulties={difficulties}
        priorities={priorities}
        taskTypes={taskTypes}
        isTypeLockedByArea={isTypeLockedByArea}
        lockedByAreaName={selectedArea?.name}
        onDifficultyChange={(v) => onChange('difficulty', v)}
        onPriorityChange={(v) => onChange('priority', v)}
        onTypeChange={(v) => {
          onChange('type', v);
          // When the type changes, academicType is cleared so that no
          // "orphan" value remains that no longer belongs to the new type.
          onChange('academicType', '');
        }}
        // Only clears the Area, never the Type. An Area with defaultTaskType
        // defines that Type by data definition; allowing a different Type with
        // the same Area still selected would be an invalid combination. Without
        // an Area, the Type is no longer locked (useTaskTypeLogic) and the user
        // is free to choose another compatible Area, or none.
        onClearArea={isTypeLockedByArea ? () => onChange('areaId', '') : undefined}
      />

      <ReadinessFields
        idPrefix={idPrefix}
        effort={values.effort}
        dateCertainty={values.dateCertainty}
        isBlocked={values.isBlocked}
        availableFrom={values.availableFrom}
        blockedByTaskId={values.blockedByTaskId}
        blockerOptions={blockerOptions}
        onBlockedByChange={(v) => onChange('blockedByTaskId', v)}
        onEffortChange={(v) => onChange('effort', v)}
        onDateCertaintyChange={(v) => onChange('dateCertainty', v)}
        onIsBlockedChange={(v) => onChange('isBlocked', v)}
        onAvailableFromChange={(v) => onChange('availableFrom', v)}
      />

      {isAcademic && (
        <AcademicFields
          idPrefix={idPrefix}
          academicType={values.academicType}
          availableAcademicTypes={availableAcademicTypes}
          onAcademicTypeChange={(v) => onChange('academicType', v)}
        />
      )}

      <ClassTimeSuggestionHint
        isEventType={isAcademic && !!academicTaskTypes.find((a) => a.key === values.academicType)?.isEvent}
        date={values.date}
        calendarTime={values.calendarTime}
        timeFieldVisible={isCalendarTimeFieldVisible(calendarConnected, values.syncToCalendar)}
        areaId={values.areaId}
        areaName={selectedArea?.name}
        onApply={(time, minutes) => {
          onChange('calendarTime', time);
          onChange('calendarDurationMinutes', String(minutes));
        }}
      />

      <GradingFields
        idPrefix={idPrefix}
        areaId={values.areaId}
        taskId={taskId}
        targetGrade={values.targetGrade}
        weightPercentage={values.weightPercentage}
        estimatedMinutes={values.estimatedMinutes}
        onTargetGradeChange={(v) => onChange('targetGrade', v)}
        onWeightPercentageChange={(v) => onChange('weightPercentage', v)}
        onEstimatedMinutesChange={(v) => onChange('estimatedMinutes', v)}
        prediction={durationPrediction}
        isPredictionLoading={isDurationPredictionLoading}
      />

      <TagInput value={values.tags} onChange={(v) => onChange('tags', v)} suggestions={tagSuggestions} />

      <OptionalInfoFields
        topics={values.topics}
        referenceLink={values.referenceLink}
        notes={values.notes}
        onTopicsChange={(v) => onChange('topics', v)}
        onReferenceLinkChange={(v) => onChange('referenceLink', v)}
        onNotesChange={(v) => onChange('notes', v)}
        calendarConnected={calendarConnected}
        syncToCalendar={values.syncToCalendar}
        onSyncToCalendarChange={(v) => onChange('syncToCalendar', v)}
        calendarTime={values.calendarTime}
        onCalendarTimeChange={(v) => onChange('calendarTime', v)}
        calendarDurationMinutes={values.calendarDurationMinutes}
        onCalendarDurationMinutesChange={(v) => onChange('calendarDurationMinutes', v)}
      />

      <ProgressAndGradeFields
        idPrefix={idPrefix}
        progressStatus={values.progressStatus ?? ''}
        realGrade={values.realGrade ?? ''}
        recalledStudyMinutes={values.recalledStudyMinutes}
        isPinned={values.isPinned}
        progressStatuses={progressStatuses}
        showProgressStatus={showProgressStatus}
        showRealGrade={showRealGrade}
        onProgressStatusChange={(v) => onChange('progressStatus', v)}
        onRealGradeChange={(v) => onChange('realGrade', v)}
        onRecalledStudyMinutesChange={(v) => onChange('recalledStudyMinutes', v)}
        onIsPinnedChange={(v) => onChange('isPinned', v)}
      />
    </>
  );
}
