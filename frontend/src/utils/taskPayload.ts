import type { TaskFormFieldValues } from '../components/Tasks/TaskFormFields';
import type { TaskFormSubmission } from '../types/models';
import { DEFAULT_DATE_CERTAINTY, hasFirmDate } from '../lib/taskReadiness';
import type { DateCertainty } from '../types/models';

// TaskForm (creation) and TaskEditForm (editing) had the same conversion of
// formData -> API payload copied in both places (number parsing,
// empty fields -> null, date -> ISO).
//
// Empty optional fields go as `null`, never `undefined`: JSON.stringify
// throws undefined away and the TaskEditForm PATCH treated an emptied field
// as "do not touch" (the old actual grade/weight stayed saved). The backend
// treats null as "clear" and, on creation, as "no value". Centralized here so the two can no longer
// diverge by accident, e.g. if one day the handling of an empty number
// changes, there is only one place to fix.
//
// `includeRealGrade` exists because only TaskEditForm has that field (a
// task only gets an actual grade after it already exists); the creation TaskForm
// never sends it.
export function buildTaskPayload(
  formData: TaskFormFieldValues,
  { includeRealGrade = false }: { includeRealGrade?: boolean } = {},
): TaskFormSubmission {
  // syncToCalendar and calendarTime are UI-only fields: the backend
  // (whitelist: true, forbidNonWhitelisted: true) would reject the request if
  // they were sent as they are. calendarTime has already been absorbed into the combined
  // `date` below; syncToCalendar is extracted separately in
  // useTasksPage.ts (decides whether to call the sync endpoint next).
  // realGrade, progressStatus and the numeric fields are taken out of `rest` because
  // they arrive as strings and are converted below.
  const {
    syncToCalendar,
    calendarTime,
    calendarDurationMinutes,
    realGrade,
    progressStatus,
    targetGrade,
    weightPercentage,
    estimatedMinutes,
    recalledStudyMinutes,
    topics,
    referenceLink,
    notes,
    academicType,
    effort,
    dateCertainty,
    availableFrom,
    blockedByTaskId,
    submissionDate,
    ...rest
  } = formData;

  return {
    ...rest,
    syncToCalendar,
    date: buildTaskDate(formData.date, calendarTime),
    // Only makes sense to save a duration when there really is a time set:
    // an all-day event has no configurable "end", and sending a
    // number here without a time would only pollute the DB for no purpose.
    calendarDurationMinutes: calendarTime ? parseInt(calendarDurationMinutes, 10) : null,
    targetGrade: targetGrade ? parseFloat(targetGrade) : null,
    weightPercentage: weightPercentage ? parseFloat(weightPercentage) : null,
    estimatedMinutes: estimatedMinutes ? parseInt(estimatedMinutes, 10) : null,
    recalledStudyMinutes: recalledStudyMinutes ? parseInt(recalledStudyMinutes, 10) : null,
    progressStatus: progressStatus || undefined,
    ...(includeRealGrade ? { realGrade: realGrade ? parseFloat(realGrade) : null } : {}),
    topics: topics || null,
    referenceLink: referenceLink || null,
    notes: notes || null,
    academicType: academicType || null,
    effort: (effort || null) as TaskFormSubmission['effort'],
    dateCertainty: (dateCertainty || DEFAULT_DATE_CERTAINTY) as TaskFormSubmission['dateCertainty'],
    // Lone "YYYY-MM-DD" = UTC midnight of that day (same rule as `date`
    // without a time, see buildTaskDate). Empty = already available.
    availableFrom: availableFrom ? new Date(availableFrom).toISOString() : null,
    blockedByTaskId: blockedByTaskId || null,
    // A date only makes sense with a set deadline; on a guess it goes back to one phase.
    submissionDate:
      submissionDate && hasFirmDate({ dateCertainty: (dateCertainty || DEFAULT_DATE_CERTAINTY) as DateCertainty })
        ? new Date(submissionDate).toISOString()
        : null,
  };
}

// Without a time (calendarTime empty): keeps the old behaviour, parsing the
// lone "YYYY-MM-DD", which JS always interprets as UTC midnight,
// regardless of the browser time zone. That exact UTC midnight is
// what CalendarService (backend) uses as the signal for "no time -> all-day
// event".
//
// With a time (calendarTime "HH:MM"): built from the local
// components (year/month/day/hour/minute), so the browser applies the user's real
// time zone (Europe/Lisbon, with correct DST) instead of forcing
// UTC. This way the time the person types is the time that appears in Google
// Calendar.
function buildTaskDate(dateStr: string, calendarTime: string): string {
  if (!calendarTime) {
    return new Date(dateStr).toISOString();
  }

  const [year, month, day] = dateStr.split('-').map(Number);
  const [hours, minutes] = calendarTime.split(':').map(Number);
  return new Date(year, month - 1, day, hours, minutes).toISOString();
}
