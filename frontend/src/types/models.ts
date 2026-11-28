// ENUMS
export type Provider = 'GOOGLE' | 'DISCORD' | 'GITHUB';
export type Role = 'USER' | 'ADMIN';
export type ProgressStatus = 'AHEAD' | 'NOT_STARTED' | 'ON_TRACK' | 'BEHIND' | 'VERY_BEHIND' | 'COMPLETED';
// How much work the task takes (independent of difficulty). See the Effort enum
// in schema.prisma; null = MODERATE.
export type Effort = 'LIGHT' | 'MODERATE' | 'HEAVY' | 'EXHAUSTIVE';
// How certain the date is. UNKNOWN/SURPRISE are never overdue (the date is only
// a guess). See the DateCertainty enum in schema.prisma.
export type DateCertainty = 'EXACT' | 'APPROXIMATE' | 'UNKNOWN' | 'SURPRISE';
// Body accepted by POST/PATCH /tasks. All optional (PATCH is partial);
// `null` clears an optional field. Mirrors the backend create-task.dto.ts.
export interface TaskWriteInput {
  areaId?: string;
  periodId?: string;
  title?: string;
  date?: string;
  type?: string;
  academicType?: string | null;
  topics?: string | null;
  notes?: string | null;
  referenceLink?: string | null;
  isPinned?: boolean;
  difficulty?: string;
  effort?: Effort | null;
  dateCertainty?: DateCertainty;
  isBlocked?: boolean;
  // Another task that must be completed first (null = none).
  blockedByTaskId?: string | null;
  availableFrom?: string | null;
  // Two-phase assignment: hand-in day (before the presentation in `date`).
  submissionDate?: string | null;
  onTime?: boolean | null;
  submissionOnTime?: boolean | null;
  priority?: string;
  progressStatus?: string;
  weightPercentage?: number | null;
  estimatedMinutes?: number | null;
  recalledStudyMinutes?: number | null;
  targetGrade?: number | null;
  realGrade?: number | null;
  calendarDurationMinutes?: number | null;
  recurrenceFrequency?: RecurrenceFrequency | null;
  recurrenceInterval?: number;
  recurrenceUntil?: string | null;
}

export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY';

// One item of POST /tasks/bulk-restore ("Undo" of the bulk delete). Mirrors
// the backend restore-tasks.dto.ts.
export type RestoreTaskInput = TaskWriteInput & {
  tags?: string[];
  completedAt?: string | null;
  subtasks?: { title: string; isDone: boolean }[];
};

export interface RestoreTasksResult {
  restored: { index: number; task: Task }[];
  failed: number[];
}

export interface WeeklyReview {
  from: string;
  to: string;
  completed: { id: string; title: string; areaName: string | null; completedAt: string }[];
  postponed: { id: string; title: string; areaName: string | null; postponedCount: number }[];
  overdueCount: number;
  studyMinutes: number;
  studyByArea: { areaName: string; minutes: number }[];
  focusAverage: number | null;
  upcoming: { id: string; title: string; areaName: string | null; date: string }[];
}

// What the forms deliver: the task body + the UI-only flag that
// decides whether to sync with Google Calendar afterwards (never goes to the API).
export interface TaskFormSubmission extends TaskWriteInput {
  syncToCalendar: boolean;
  // UI only (never goes in the POST /tasks body): checklist titles
  // typed in the creation form, sent afterwards through /subtasks/bulk.
  subtasks?: string[];
}

// Checklist item inside a task: only title + done. No weight/grade.
export interface Subtask {
  id: string;
  taskId: string;
  title: string;
  isDone: boolean;
  sortOrder: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CalendarFeedStatus {
  enabled: boolean;
  token: string | null;
}

export type Difficulty = 'VERY_EASY' | 'EASY' | 'MEDIUM' | 'HARD' | 'VERY_HARD';
// Priority stopped being a fixed union ('LOW'|'MEDIUM'|'HIGH') the moment
// it became an admin-managed catalog (see AdminPriority/PriorityOption
// below) - it's just whatever key the admin's Priority rows use, a plain
// string, same as `type`/`academicType` already were.
export type SecurityEventType =
  | 'RATE_LIMIT_EXCEEDED'
  | 'ADMIN_PAD_DELETED'
  | 'ADMIN_PAD_SOURCE_BLOCKED'
  | 'REFRESH_TOKEN_REUSE';

// Session of a signed-in device (GET /auth/sessions). ipMasked
// already comes with the end hidden by the backend; current = this browser.
export interface DeviceSession {
  id: string;
  userAgent: string | null;
  ipMasked: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}
// No longer fixed union types: now they come from the DB (a table the
// admin can edit), so they're `string` (the "key" returned by /tasks/meta).
export type TaskType = string;
export type AcademicTaskType = string;

// Shape returned by /tasks/meta to populate selects
export interface TaskTypeOption {
  key: string;
  label: string;
  colorHex?: string | null;
}

export interface AcademicTaskTypeOption {
  key: string;
  label: string;
  taskTypeKey: string; // which TaskType it belongs to, e.g. "ACADEMIC"
  // Fixed-date event (test, exam): finishing it late never counts as late.
  isEvent?: boolean;
}

export interface TaskMeta {
  taskTypes: TaskTypeOption[];
  academicTaskTypes: AcademicTaskTypeOption[];
  difficulties: string[];
  efforts?: string[];
  dateCertainties?: string[];
  priorities: PriorityOption[];
  progressStatuses: string[];
}

// POST /tasks/import request row - see backend's ImportTaskRowDto. Built
// on the frontend by mapping the spreadsheet's Area/Type NAME columns to
// the IDs/keys the backend expects (see utils/parseTaskImportFile.ts).
export interface ImportTaskRow {
  areaId: string;
  periodId?: string;
  title: string;
  date: string;
  type: string;
  academicType?: string;
  topics?: string;
  weightPercentage?: number;
  difficulty?: Difficulty;
  effort?: Effort;
  progressStatus?: ProgressStatus;
  targetGrade?: number;
  realGrade?: number;
}

// POST /tasks/import response.
export interface ImportTaskRowResult {
  row: number;
  success: boolean;
  taskId?: string;
  error?: string;
}

export interface ImportTasksResult {
  created: number;
  failed: number;
  results: ImportTaskRowResult[];
}

// A concrete class, already saved (GET /schedule). See the full comment
// on the ClassOccurrence model in schema.prisma for the "why" of there being no
// recurrence/exceptions here: this is always a real, dated occurrence.
export interface ClassOccurrence {
  id: string;
  userId: string;
  date: string;
  startMinutes: number;
  endMinutes: number;
  subject: string;
  location: string | null;
  professor: string | null;
  externalUid: string;
  // null = not marked, true = attended, false = absent (PATCH /schedule/:id/attendance).
  attended?: boolean | null;
  // Class that did not happen (teacher absent): struck through, no attendance.
  cancelled?: boolean;
}

// GET /schedule/attendance: one row per subject, only classes up to today.
// GET /schedule/study-vs-class: study per course vs classes given.
export interface StudyVsClassRow {
  areaId: string;
  areaName: string;
  colorHex: string;
  classMinutes: number;
  studyMinutes: number;
  // Study minutes per class minute; null without any class held.
  ratio: number | null;
}

export interface StudyVsClass {
  rows: StudyVsClassRow[];
  unlinkedSubjects: string[];
}

// GET /schedule/ects-workload: actual hours per course with credits.
// classMinutes = classes given and not missed up to today; studyMinutes = finished
// focus sessions.
export interface EctsWorkloadCourse {
  areaId: string;
  name: string;
  credits: number;
  classMinutes: number;
  studyMinutes: number;
}

export interface EctsWorkload {
  courses: EctsWorkloadCourse[];
  unlinkedSubjects: string[];
}

export interface SubjectAttendance {
  subject: string;
  attended: number;
  missed: number;
  unmarked: number;
}

// An already parsed line of an .ics (see utils/parseIcsSchedule.ts). It is what
// goes in the body of POST /schedule/import.
export interface ImportScheduleRow {
  date: string;
  startMinutes: number;
  endMinutes: number;
  subject: string;
  location?: string;
  professor?: string;
  externalUid: string;
}

export interface ImportScheduleRowResult {
  row: number;
  success: boolean;
  error?: string;
}

export interface ImportScheduleResult {
  imported: number;
  failed: number;
  // Old classes replaced (deleted) by this import.
  removed?: number;
  results: ImportScheduleRowResult[];
}

// GET /study-plan response. Mirrors study-plan.types.ts on the backend.
export interface StudyPlanSuggestion {
  date: string;
  startMinutes: number;
  endMinutes: number;
  // 'review': light consolidation revision of a course (synthetic taskId,
  // not a real task).
  kind?: 'task' | 'review';
  taskId: string;
  taskTitle: string;
  areaId?: string;
  areaName?: string;
  areaColorHex?: string;
  isOvertime: boolean;
}

export type EstimateSource =
  | 'manual'
  | 'manual_calibrated'
  | 'predicted'
  | 'course_history'
  | 'default';

export interface StudyPlanTask {
  taskId: string;
  title: string;
  areaName: string;
  areaColorHex: string;
  deadline: string;
  estimateMinutes: number;
  estimateSource: EstimateSource;
  loggedMinutes: number;
  neededMinutes: number;
  plannedMinutes: number;
  overtimeMinutes: number;
  shortfallMinutes: number;
}

export interface StudyPlanDay {
  date: string;
  classMinutes: number;
  workMinutes: number;
  studyMinutes: number;
  // Part of studyMinutes that is consolidation revision.
  reviewMinutes?: number;
  overtimeMinutes: number;
  freeMinutes: number;
}

export type CapacityStatus = 'no_work' | 'on_track' | 'overtime' | 'short';

export interface StudyPlanSummary {
  status: CapacityStatus;
  neededMinutes: number;
  plannedMinutes: number;
  overtimeMinutes: number;
  shortfallMinutes: number;
  availableMinutes: number;
  calibrationFactor: number | null;
  predictionMethod: 'insufficient_data' | 'linear_regression' | 'mlp';
}

export interface StudyPlanResult {
  suggestions: StudyPlanSuggestion[];
  tasks: StudyPlanTask[];
  days: StudyPlanDay[];
  summary: StudyPlanSummary;
  dailyLimitMinutes: number;
  overtimeExtraMinutes: number;
}

// A stored work shift (GET /work-shifts). Exactly one of dayOfWeek (weekly)
// or date (one-off) is set.
export interface WorkShift {
  id: string;
  dayOfWeek: number | null;
  date: string | null;
  // Weekly ones only: first day the shift counts. null = since always.
  startsOn: string | null;
  startMinutes: number;
  endMinutes: number;
  commitmentId: string | null;
  // Already resolved on the server: name and travel of the place, when there is one.
  bufferMinutes: number;
  label: string | null;
  // Address (of the place or of the one-off event) and means of transport.
  address: string | null;
  commuteMode: CommuteMode | null;
}

// A place/commitment (e.g. a job) with its own travel.
export interface Commitment {
  id: string;
  name: string;
  commuteMinutes: number;
  // Place address and means of transport used to calculate the trip from home.
  address: string | null;
  commuteMode: CommuteMode;
  // Fixed days off: weekdays (0=Sun..6=Sat) when one never works here.
  daysOff: number[];
  // Job: contract type (null = not a job / not stated) and last
  // day (ISO, UTC midnight). After it the weekly shifts end.
  contractType: ContractType | null;
  endsOn: string | null;
  // false = on national holidays the weekly shifts here disappear.
  worksOnHolidays: boolean;
}

export type ContractType = 'PERMANENT' | 'FIXED_TERM' | 'INTERNSHIP';

export interface CommitmentWithShifts extends Commitment {
  shifts: WorkShift[];
}

export interface CommitmentsOverview {
  commitments: CommitmentWithShifts[];
  ungroupedShifts: WorkShift[];
}

export interface UpdateWorkShiftInput {
  dayOfWeek?: number;
  date?: string;
  startsOn?: string | null;
  startMinutes?: number;
  endMinutes?: number;
  commitmentId?: string | null;
}

export type CopyWeekMode = 'one-off' | 'fixed';

export interface CopyWeekInput {
  fromWeekStart: string;
  toWeekStart?: string;
  mode: CopyWeekMode;
}

export interface CopyWeekResult {
  created: WorkShift[];
  skipped: number;
  // Skipped for falling on a fixed day off of the place.
  dayOffSkipped?: number;
  sourceCount: number;
}

// GET /study-plan/grade-projection: grade predicted from study time.
export type GradeProjectionStatus = 'ready' | 'not_enough_data' | 'no_clear_link' | 'nothing_pending';

export interface GradeProjectionTask {
  taskId: string;
  title: string;
  areaId: string;
  areaName: string;
  areaColorHex: string;
  deadline: string;
  weightPercentage: number;
  minutesBasis: number;
  projectedGrade: number | null;
  rangeGrade: { low: number; high: number } | null;
  gainPerExtraHour: number | null;
  minutesForTarget: number | null;
  targetGrade: number | null;
  basis: 'course' | 'overall' | null;
  sampleSize: number;
  reason: 'not_enough_data' | 'no_clear_link' | null;
  gradeMin: number;
  gradeMax: number;
}

export interface BackfillCandidate {
  taskId: string;
  title: string;
  areaName: string;
  areaColorHex: string;
  date: string;
  grade: number;
  gradeMax: number;
}

// GET /study-plan/plan-scenario - cartao "If all goes according to plan".
export interface PlanScenarioFill {
  label: string;
  kind: 'component' | 'task';
  weightPercentage: number;
  grade: number;
  source: 'course_median' | 'period_median';
}

export interface PlanScenarioCourse {
  areaId: string;
  areaName: string;
  areaColorHex: string;
  currentAverage: number | null;
  projectedFinal: number | null;
  planFinal: number | null;
  delta: number | null;
  plannedWeight: number;
  missingWeight: number;
  fills: PlanScenarioFill[];
}

export interface PlanScenario {
  gradeMin: number;
  gradeMax: number;
  passThreshold: number;
  courses: PlanScenarioCourse[];
}

export interface GradeProjection {
  status: GradeProjectionStatus;
  trainingSamples: number;
  minSamplesNeeded: number;
  tasks: GradeProjectionTask[];
  backfillCandidates: BackfillCandidate[];
}

// GET /study-plan/courses: actual data per course.
export interface CourseForecast {
  areaId: string;
  areaName: string;
  areaColorHex: string;
  studiedMinutes: number;
  completedTasks: number;
  avgMinutesPerCompletedTask: number | null;
  avgMinutesPerGradedTask: number | null;
  pendingTasks: number;
  remainingMinutes: number;
  nextDeadline: string | null;
}

// A shift expanded to a concrete day (GET /work-shifts/range).
export interface WorkShiftOccurrence {
  shiftId: string;
  commitmentId: string | null;
  date: string;
  startMinutes: number;
  endMinutes: number;
  bufferMinutes: number;
  label: string | null;
  isRecurring: boolean;
  // Exception that changed this day (to undo it); shift at another time only
  // that day; and, with withSkipped, the reason for not happening.
  exceptionId?: string | null;
  retimed?: boolean;
  skipped?: ShiftSkipReason | null;
}

export type ShiftSkipReason = 'OFF' | 'HOLIDAY';
export type ScheduleExceptionKind = 'OFF' | 'RETIME';

// GET /schedule-exceptions: days off, holidays and time changes of the weekly
// timetable between two days (inclusive).
export interface ScheduleException {
  id: string;
  kind: ScheduleExceptionKind;
  shiftId: string | null;
  commitmentId: string | null;
  startsOn: string;
  endsOn: string;
  startMinutes: number | null;
  endMinutes: number | null;
  note: string | null;
}

export interface CreateScheduleExceptionInput {
  kind: ScheduleExceptionKind;
  shiftId?: string;
  commitmentId?: string;
  /** YYYY-MM-DD */
  startsOn: string;
  endsOn: string;
  startMinutes?: number;
  endMinutes?: number;
  note?: string;
}

export interface CreateWorkShiftInput {
  commitmentId?: string;
  dayOfWeek?: number;
  date?: string;
  startsOn?: string;
  startMinutes: number;
  endMinutes: number;
  bufferMinutes?: number;
  label?: string;
  address?: string;
  commuteMode?: CommuteMode;
}

// Full records used only by the admin area (/admin/task-types,
// /admin/academic-task-types) - distinct from the *Option types above
// (those are the "trimmed down" version for populating selects, coming
// from /tasks/meta). Note: there's no editable "key" here on purpose -
// it's auto-generated by the backend from the label and never exposed for
// editing (only the label, color, order, and active/inactive state are).
export interface AdminTaskType {
  // Tasks (of all users) with this type. Only comes in listings: the
  // create or edit response does not carry it.
  taskCount?: number;
  id: string;
  key: string;
  label: string;
  colorHex: string | null;
  order: number;
  isActive: boolean;
  academicTaskTypes: { id: string; key: string; label: string; isActive: boolean }[];
}

export interface AdminAcademicTaskType {
  // Tasks (of all users) with this type. Only comes in listings: the
  // create or edit response does not carry it.
  taskCount?: number;
  id: string;
  key: string;
  label: string;
  order: number;
  isActive: boolean;
  isEvent: boolean;
  taskTypeId: string;
  taskType: { id: string; key: string; label: string; colorHex: string | null } | null;
}

export interface AdminPriority {
  id: string;
  key: string;
  label: string;
  colorHex: string | null;
  order: number;
  isActive: boolean;
}

// Shape returned in TaskMeta.priorities (see /tasks/meta) - same trimmed
// "for populating selects" shape as TaskTypeOption, now that Priority is
// a real admin-managed catalog instead of a fixed enum.
export interface PriorityOption {
  key: string;
  label: string;
  colorHex: string | null;
}

// 
// MODELS
// 

// Matches the CommuteMode enum of schema.prisma and the values
// accepted by the Google Distance Matrix API (lowercase in the request, see
// ScheduleService.estimateCommute).
export type CommuteMode = 'DRIVING' | 'WALKING' | 'BICYCLING' | 'TRANSIT';

export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'BANNED';

export interface User {
  id: string;
  email: string;
  role: Role;
  name: string | null;
  avatarUrl: string | null;
  createdAt: string;
  // true if the account already has a password credential (via Supabase
  // Auth) - false for accounts that only ever signed in via OAuth. Never
  // exposes supabaseAuthId itself, only this boolean.
  hasPassword: boolean;
  // false only when the backend requires email verification and this account
  // (email+password) has not confirmed yet. Optional: admin responses do not carry it.
  emailVerified?: boolean;
  // Preferencias (Profile > Preferences).
  deadlineEmailReminders?: boolean;
  deadlinePushReminders?: boolean;
  // Push notification types turned off (see lib/pushKinds.ts).
  mutedPushKinds?: string[];
  spacedReviewsEnabled?: boolean;
  // New Notebook entries are born hidden from friends.
  notesPrivateByDefault?: boolean;
  // 2FA: available = backend flag (false => hide everything); enabled = this account has 2FA.
  twoFactorAvailable?: boolean;
  twoFactorEnabled?: boolean;

  // Only filled in admin responses (GET/PATCH /users, /users/:id),
  // see USER_ADMIN_SELECT in users.service.ts. Optional here because
  // /auth/me (the app "me", see AuthContext) does not return them.
  status?: UserStatus;
  suspendedUntil?: string | null;
  statusReason?: string | null;
  statusUpdatedAt?: string | null;
  statusUpdatedBy?: { id: string; name: string | null; email: string } | null;
  // Friend code (null = has not opened Social yet).
  friendCode?: string | null;

  // Active dashboard (selected Program + Period) - null while
  // AcademicContext hasn't resolved/created the default "General" yet.
  activeProgramId: string | null;
  activePeriodId: string | null;

  // Timetable/study plan (Phase 6): all optional, null = never
  // configured. See CommuteSettingsCard.tsx and Schedule.tsx.
  commuteMinutes: number | null;
  // Not every student has a car: see the full comment on
  // CommuteMode in schema.prisma. Always set (has @default in the
  // schema), never null.
  commuteMode: CommuteMode;
  homeAddress: string | null;
  campusAddress: string | null;
  quietHoursStart: number | null;
  quietHoursEnd: number | null;

  // Optional relations (depends on what your backend returns)
  areas?: Area[];
  tasks?: Task[];
}

export type AppealResolution = 'APPROVED' | 'DENIED';

export interface AppealSummary {
  id: string;
  createdAt: string;
  resolution: AppealResolution | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
}

// GET /account-status/me - alimenta o AccountBlockedPage.
export interface AppealAvailability {
  appealsUsed: number;
  maxAppeals: number;
  nextAppealAllowedAt: string | null;
  appealsExhausted: boolean;
}

export interface AccountStatusInfo {
  status: UserStatus;
  suspendedUntil: string | null;
  statusReason: string | null;
  statusUpdatedAt: string | null;
  appeal: AppealSummary | null;
  // null for ACTIVE accounts: see AccountStatusController.getMyStatus.
  appealAvailability: AppealAvailability | null;
}

// Admin view (GET /appeals): besides everything AppealSummary already
// has, includes who submitted it and who resolved it.
export interface AppealAdmin extends AppealSummary {
  message: string;
  statusAtSubmission: UserStatus;
  reasonAtSubmission: string | null;
  user: { id: string; name: string | null; email: string };
  resolvedBy: { id: string; name: string | null; email: string } | null;
}

// GET /appeals: same paginated shape as PaginatedSecurityLogs.
export interface PaginatedAppeals {
  total: number;
  skip: number;
  take: number;
  appeals: AppealAdmin[];
}



export interface AcademicProgram {
  id: string;
  userId: string;
  name: string;
  gradeScale: string;
  isActive: boolean;
  order: number;
  createdAt: string;
  // Default for whether each subject's final grade is rounded to the
  // nearest whole number before the credit-weighted average is computed.
  // Periods can override this individually (see AcademicPeriod.roundFinalGrade).
  roundFinalGrade: boolean;
  // Each interim grade (test, component) is rounded before averaging (15.5 counts as 16).
  roundInterimGrades: boolean;
}

export interface AcademicPeriod {
  id: string;
  programId: string;
  name: string;
  startDate: string;
  endDate: string | null;
  isArchived: boolean;
  archivedAt: string | null;
  // When true, this is the period its program auto-selects on switch/reload
  // instead of the chronologically most recent one - see togglePeriodPin.
  isPinned: boolean;
  createdAt: string;
  // Overrides AcademicProgram.roundFinalGrade for this period. null = inherit
  // the program's default.
  roundFinalGrade: boolean | null;
}

// Returned by GET /periods/:id/average and GET /programs/:id/average.
// average === null when there isn't any graded task yet (realGrade set) -
// distinct from 0, which would be a real (very bad) average.
export interface WeightedAverage {
  average: number | null;
  gradedTaskCount: number;
  // Sum of the weights (credits, at the program/period level) actually
  // used to compute `average` - used by the dashboard credit simulator to
  // project "what if I add one more graded item" client-side.
  totalWeight: number;
}

export interface PeriodAverage extends WeightedAverage {
  periodId: string;
  periodName: string;
}

export interface ProgramAverage extends WeightedAverage {
  programId: string;
  programName: string;
}

// Returned by GET /programs/:id/periods-comparison - one item per period
// of the program, ordered by startDate asc.
export interface PeriodComparisonEntry extends WeightedAverage {
  periodId: string;
  periodName: string;
  startDate: string;
  isArchived: boolean;
}

// Returned by GET /programs/:id/credits.
export interface CreditsAreaSummary {
  areaId: string;
  areaName: string;
  credits: number | null;
  average: number | null;
  passed: boolean;
}

export interface CreditsSummary {
  programId: string;
  programName: string;
  gradeScale: string;
  passThreshold: number;
  earnedCredits: number;
  attemptedCredits: number;
  areas: CreditsAreaSummary[];
}

// Returned by GET /periods/:id/report-card (printable report card page).
export interface PeriodReportCard extends Omit<CreditsSummary, 'areas'> {
  periodId: string;
  periodName: string;
  startDate: string;
  endDate: string | null;
  average: number | null;
  gradedTaskCount: number;
  areas: CreditsAreaSummary[];
}

export interface Area {
  id: string;
  userId: string;
  name: string;
  colorHex: string;
  // Key of the TaskType this Area defaults to (null = no type associated).
  defaultTaskType: string | null;
  // Credits (ECTS or equivalent) for this course. null = no credits set
  // (e.g. secondary school) - enters with weight 1 in the average calculation.
  credits: number | null;
  // Only filled when GET /areas was called with a concrete
  // periodId. Never used to hide the Area, only to group/sort
  // in the Notebook selector (see NotebookSubjectPicker).
  usedInPeriod?: boolean;
  // Official (admin catalogue) vs personal (only yours). isMine = personal and yours.
  isOfficial: boolean;
  isMine: boolean;
  // Official area the user turned off (only relevant for official ones).
  isHidden?: boolean;
  // Request for the personal area to become official.
  proposalStatus: AreaProposalStatus;
  proposedAt?: string | null;
  // Rejection reason given by the admin (only filled for the owner).
  proposalReviewNote?: string | null;
}

export type AreaProposalStatus = 'NONE' | 'PENDING' | 'REJECTED';

// GET /areas/proposals (admin).
export interface AreaProposal {
  id: string;
  name: string;
  colorHex: string;
  credits: number | null;
  defaultTaskType: string | null;
  proposedAt: string;
  proposedBy: string | null;
}

export interface Task {
  id: string;
  userId: string;
  areaId: string;
  title: string;
  date: string; // ISO String format from backend

  // Which period (semester/academic year) this task belongs to.
  periodId: string;
  
  // Typology
  type: TaskType;
  academicType: AcademicTaskType | null;
  // True when the academic type is a fixed-date event (test, exam).
  academicTypeIsEvent?: boolean;
  topics: string | null;
  notes: string | null;
  tags?: string[];
  isPinned: boolean;
  // Manual drag-and-drop order in TaskGrid - lower first. Set via
  // PATCH /tasks/reorder (reorderTasks in tasksService.ts).
  sortOrder: number;

  // Execution Metadata
  weightPercentage: number | null;
  difficulty: Difficulty;
  effort: Effort | null;
  dateCertainty: DateCertainty;
  // Cannot be started yet: locked without a date, or opens at availableFrom.
  isBlocked: boolean;
  blockedByTaskId?: string | null;
  availableFrom: string | null;
  // Two-phase assignment: hand-in on this day, presentation on `date`.
  submissionDate?: string | null;
  // Answer to "did you finish in time?" when completing after the deadline (beats the
  // calculation by completedAt); the same for the hand-in. null = not answered.
  onTime?: boolean | null;
  submissionOnTime?: boolean | null;
  // Nullable, unlike difficulty: see the comment on priorityId in
  // schema.prisma (optional on purpose). priorityLabel/priorityColorHex
  // come ready from the backend (toResponse) so the badges do not need to
  // cross-reference the /tasks/meta list just to show a text and a colour.
  priority: string | null;
  priorityLabel: string | null;
  priorityColorHex: string | null;
  // Order from /admin/priorities (lower = higher priority), null without
  // priority. Only used by the "Priority" sort mode in Tasks.tsx.
  priorityOrder: number | null;
  // System suggestion (never applied by itself); null = completed or same as the current one.
  suggestedPriorityKey?: string | null;
  // Historical, never decreases: see the comment in schema.prisma. Counts
  // any time the date moved later, not only the quick
  // "+1 Day" button.
  postponedCount: number;
  progressStatus: ProgressStatus;
  referenceLink: string | null;
  // How long you expect this task to take, in minutes. Manual estimate -
  // see api/predictionService.ts for the model-generated suggestion.
  estimatedMinutes: number | null;
  // Approximate study time written from memory (old tasks, without sessions).
  recalledStudyMinutes?: number | null;
  
  // Evaluation
  targetGrade: number | null;
  realGrade: number | null;
  
  // Integrations & Timestamps
  googleCalendarEventId: string | null;
  // Duration (minutes) of the Google Calendar event, only relevant when
  // the task has a time set. Null = backend defaults to 60min.
  calendarDurationMinutes: number | null;
  createdAt: string;
  // Prisma @updatedAt - touched on every update(), not just user-visible
  // fields. Feeds StaleTasksCard.tsx ("pending, untouched in a while").
  updatedAt: string;
  completedAt: string | null; // Actual moment it moved to COMPLETED
  lastOverdueCheckAt: string | null; // Last time the overdue check-in asked about this task

  // Task checklist (comes sorted from the backend).
  subtasks?: Subtask[];
  // Number of attached files (count only); absent in old payloads.
  attachmentCount?: number;

  // Recurrence: on completion the next occurrence is created.
  recurrenceFrequency?: RecurrenceFrequency | null;
  recurrenceInterval?: number;
  recurrenceUntil?: string | null;
  // Spaced revision: id of the task that originated it.
  spacedReviewOfTaskId?: string | null;
  // Only in the PATCH /tasks/:id response when completing created new tasks
  // (next occurrence / spaced revisions).
  spawnedTasks?: Task[];

  // Optional relations
  area?: Area;
}

export interface ApiKey {
  id: string;
  userId: string;
  keyHash: string;
  name: string;
  createdAt: string;
  lastUsed: string | null;
}

// Only ADMIN if the key was explicitly created with that scope by an
// admin user - see backend AuthService.generateApiKey(), which refuses
// to honor a requested ADMIN scope from anyone whose own Role isn't
// already ADMIN.
export type ApiKeyScope = 'TASKS' | 'ADMIN';

// What GET /auth/api-keys actually returns - never includes keyHash or
// userId, just enough for the user to recognize and manage their keys.
export interface ApiKeySummary {
  id: string;
  name: string;
  scope: ApiKeyScope;
  createdAt: string;
  lastUsed: string | null;
}

export interface Identity {
  id: string;
  userId: string;
  provider: Provider;
  providerAccountId: string;
  accessToken: string | null;
  refreshToken: string | null;
  scope: string | null;
  createdAt: string;
}

export interface SecurityLog {
  id: string;
  type: SecurityEventType;
  ip: string;
  method: string;
  path: string;
  userAgent: string | null;
  // How many blocked requests this row aggregates (LoggingThrottlerGuard).
  count: number;
  createdAt: string;
  userId: string | null;
  user: { id: string; email: string; name: string | null } | null;
}

export interface PaginatedSecurityLogs {
  total: number;
  skip: number;
  take: number;
  logs: SecurityLog[];
}

export interface SecurityLogsStats {
  totalLastHour: number;
  totalLast24h: number;
  topOffenders: { ip: string; count: number }[];
}

export interface BannedIp {
  id: string;
  ip: string;
  reason: string | null;
  createdAt: string;
  // null = permanent.
  expiresAt: string | null;
  // Computed by the server: an expired ban no longer blocks.
  isExpired: boolean;
  bannedByUserId: string | null;
  bannedBy: { id: string; name: string | null; email: string } | null;
}

// FOCUS / STUDY SESSIONS

export interface StudySession {
  id: string;
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  taskId: string | null;
  areaId: string | null;
  task: { id: string; title: string } | null;
  area: { id: string; name: string; colorHex: string } | null;
  // null while the session is active (endedAt doesn't exist yet)
  durationSeconds: number | null;
  // 1 (scattered) to 5 (fully focused); null if you did not answer.
  focusRating: number | null;
  // Session written afterwards, not timed.
  isManual: boolean;
  // Times you pressed "Got distracted" during the session.
  distractionCount?: number;
}

export interface HeatmapCell {
  dayOfWeek: number; // 0 (Sunday) - 6 (Saturday)
  hourBucket: number; // 0 (00h-04h) - 5 (20h-24h)
  totalMinutes: number;
  sessionCount: number;
}
export type AgentTriggerMode = 'ANY' | 'ALL';
export type AgentFailMode = 'CLOSED' | 'OPEN';

export interface AgentConfig {
  triggerMode: AgentTriggerMode;
  hasOverdueTasks: boolean;
  hasOverdueCheckins: boolean;
  minDifficultyToday: Difficulty | null;
  anyTaskToday: boolean;
  // Locks while a Focus session is running.
  blockDuringFocus: boolean;
  minProgressStatus: ProgressStatus | null;
  blockedProcesses: string[];
  blockedDomains: string[];
  failMode: AgentFailMode;
  pollIntervalSeconds: number;
  isConfigured: boolean;
}
// --- Notebook ---------------------------------------------------------

export interface StrokePoint {
  x: number;
  y: number;
  pressure?: number;
}

// A complete vector stroke: see the comment on NotebookEntry.drawingStrokes
// in schema.prisma for the "why" of not saving a rasterized PNG.
export interface Stroke {
  points: StrokePoint[];
  color: string;
  width: number;
}

// A structured table inside an entry: see the comment on
// NotebookEntry.tables in schema.prisma. `id` only serves as a local
// key/reference while editing; generated in the frontend, the backend stores it
// as it comes.
export interface NotebookTable {
  id: string;
  rows: string[][];
}

// A free text label on the canvas (not attached to any shape),
// for writing words/sentences with the keyboard on top of the hand
// drawing, instead of only symbols/shapes. x/y are the top left corner,
// in the same fixed viewBox coordinates (see VIEW_WIDTH/VIEW_HEIGHT in
// NotebookCanvas.tsx). fontSize/color are optional in what comes from the API
// (old entries do not have them): the frontend applies a default on read.
export interface CanvasTextItem {
  id: string;
  x: number;
  y: number;
  text: string;
  fontSize?: number;
  color?: string;
}

// Positionable icon on the canvas: see the comment on
// NotebookEntry.canvasShapes in schema.prisma. x/y/width/height in the
// same fixed coordinates of the canvas viewBox (see VIEW_WIDTH/
// VIEW_HEIGHT in NotebookCanvas.tsx), not in screen pixels.
export type CanvasShapeType = 'router' | 'switch' | 'firewall' | 'server' | 'pc' | 'cloud' | 'ap';

export interface CanvasShape {
  id: string;
  type: CanvasShapeType;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
}

// A link between two shapes, recalculated on each render from the
// current position of fromShapeId/toShapeId (see clipPointToRectEdge in
// canvasGeometry.ts), so it "follows" the shape when dragged, without
// storing coordinates of its own. If a referenced shape is deleted, the
// link is orphaned and is no longer drawn (see NotebookCanvas.tsx).
// In practice it never happens because deleting a shape also deletes its
// links (removeLinksForShape).
export interface CanvasLink {
  id: string;
  fromShapeId: string;
  toShapeId: string;
  label: string;
}

export interface NotebookPhoto {
  id: string;
  notebookEntryId: string;
  storagePath: string;
  position: number;
  // Signed URL generated by the backend on each read, expires by itself. Never
  // keep this across navigations.
  url: string | null;
}

// General file attached to an entry (PDF, DOCX/PPTX/XLSX, ZIP,
// code/text): see the comment on NotebookAttachment in schema.prisma.
// originalFileName is the name as uploaded, for showing/downloading;
// extension is the real type validated in the backend (it may not match the
// extension of originalFileName, if the user uploaded a badly
// named file).
export interface NotebookAttachment {
  id: string;
  notebookEntryId: string;
  storagePath: string;
  originalFileName: string;
  extension: string;
  sizeBytes: number;
  // Signed URL with forced download, generated by the backend on each read.
  url: string | null;
}

// A link stored apart from textContent: see the comment on
// NotebookEntry.usefulLinks in schema.prisma.
export interface UsefulLink {
  id: string;
  label: string;
  url: string;
}

export type NotebookEntryType = 'NOTE' | 'STUDY' | 'CLASS';

export interface NotebookEntry {
  id: string;
  userId: string;
  areaId: string;
  classOccurrenceId: string | null;
  title: string;
  entryType: NotebookEntryType;
  // Only meaningful when entryType is 'CLASS': see the comment in
  // schema.prisma about why it is not derived from the title.
  classNumber: number | null;
  textContent: string | null;
  drawingStrokes: Stroke[] | null;
  tables: NotebookTable[] | null;
  canvasShapes: CanvasShape[] | null;
  canvasLinks: CanvasLink[] | null;
  canvasTexts: CanvasTextItem[] | null;
  usefulLinks: UsefulLink[] | null;
  // Height of the whiteboard viewBox (width always stays fixed at 800).
  // null/undefined = uses the default (see DEFAULT_CANVAS_HEIGHT in
  // NotebookCanvas.tsx). Extendable with the "Add more space" button, instead
  // of supporting several boards per entry (simpler, solves the same
  // problem of "running out of space").
  canvasHeight: number | null;
  date: string;
  // Hidden from friends with access to the notes of this course.
  privateFromFriends?: boolean;
  photos: NotebookPhoto[];
  attachments: NotebookAttachment[];
  // Version (Prisma @updatedAt): sent as baseUpdatedAt when saving.
  updatedAt?: string;
}

// Row of the list of a course (GET /notebook/entry-summaries): without the
// content, which comes on demand (GET /notebook/entries/:id) when the entry is
// opened. A drawn class is ~80 KB of JSON that the list never showed.
export interface NotebookEntrySummary {
  id: string;
  areaId: string;
  title: string;
  entryType: NotebookEntryType;
  classNumber: number | null;
  date: string;
  // Start of the text (up to 400 characters, still with markdown).
  preview: string | null;
  photoCount: number;
  attachmentCount: number;
}

// GET /notebook/search returns only the summary (no content or signed URLs);
// the full entry comes from GET /notebook/entries/:id on open.
export interface NotebookSearchResult extends NotebookEntrySummary {
  area: { id: string; name: string; colorHex: string };
}

// Public shape returned by GET /notebook/shared/:token, on purpose
// smaller than NotebookEntry (without internal id/userId/areaId/classOccurrenceId),
// see NotebookService.getSharedEntry in the backend.
export interface SharedNotebookEntry {
  title: string;
  entryType: NotebookEntryType;
  classNumber: number | null;
  textContent: string | null;
  drawingStrokes: Stroke[] | null;
  tables: NotebookTable[] | null;
  canvasShapes: CanvasShape[] | null;
  canvasLinks: CanvasLink[] | null;
  canvasTexts: CanvasTextItem[] | null;
  canvasHeight: number | null;
  usefulLinks: UsefulLink[] | null;
  date: string;
  // Version read: the co-owner saves over it (409 if the owner changed it meanwhile).
  updatedAt?: string;
  area: { name: string; colorHex: string };
  photos: NotebookPhoto[];
  attachments: NotebookAttachment[];
}

export type NotebookShareVisibility = 'PUBLIC' | 'AUTHORIZED';

// Mirrors ShareAccessRequestStatus in the backend schema.
export type ShareAccessRequestStatus = 'PENDING' | 'APPROVED' | 'DENIED';

// Role given by the owner on approval: VIEWER reads, EDITOR proposes changes the
// owner approves/rejects, CO_OWNER edits directly. OWNER only appears in SharedRole.
export type ShareAccessRole = 'VIEWER' | 'EDITOR' | 'CO_OWNER';
export type SharedRole = ShareAccessRole | 'OWNER';

export interface ShareAccessRequest {
  id: string;
  status: ShareAccessRequestStatus;
  accessRole: ShareAccessRole;
  // true = invite from the owner to a friend (PENDING = waiting for the invitee).
  invitedByOwner: boolean;
  createdAt: string;
  decidedAt: string | null;
  requestingUser: { id: string; name: string | null; email: string; avatarUrl: string | null };
}

// GET /notebook/entries/:id/share/visits (owner only).
export interface ShareVisitViewer {
  name: string | null;
  avatarUrl: string | null;
  isAnonymous: boolean;
  count: number;
  firstVisitAt: string;
  lastVisitAt: string;
}
export interface ShareVisits {
  totalVisits: number;
  uniqueVisitors: number;
  viewers: ShareVisitViewer[];
}

export type FeedbackCategory = 'BUG' | 'IDEA' | 'TRANSLATION' | 'CONFUSING' | 'OTHER';

// How a closed feedback ended (null while open).
export type FeedbackResolution = 'DONE' | 'REJECTED';

export interface FeedbackAuthor {
  id: string;
  name: string | null;
  email: string;
  status: UserStatus;
  // When set, the user cannot send feedback (blocked only here).
  feedbackMutedAt: string | null;
}

export interface FeedbackItem {
  id: string;
  category: FeedbackCategory;
  rating: number | null;
  message: string;
  language: string;
  page: string | null;
  createdAt: string;
  isResolved: boolean;
  resolution: FeedbackResolution | null;
  adminReply: string | null;
  repliedAt: string | null;
  // The author's answer to adminReply (cleared by a new admin reply).
  userReply: string | null;
  userRepliedAt: string | null;
  // null when the account was deleted.
  user: FeedbackAuthor | null;
}

// What the author sees of their own feedback (GET /feedback/mine).
export type MyFeedbackItem = Pick<
  FeedbackItem,
  | 'id'
  | 'category'
  | 'message'
  | 'createdAt'
  | 'isResolved'
  | 'resolution'
  | 'adminReply'
  | 'repliedAt'
  | 'userReply'
  | 'userRepliedAt'
>;

// Mirrors SharedEntryResult in the backend's notebook.service.ts - a
// visitor to /shared/:token can be in one of 5 states, not just
// "here's the content or a 404". Only 'ok' carries the actual entry.
// For navigating from a shared note: the owner gets the note id
// ("Open in notebook"); a friend of the owner gets who shared it.
export interface SharedEntryContext {
  ownEntryId: string | null;
  owner: { userId: string; name: string | null; avatarUrl: string | null } | null;
}

export type SharedEntryResult =
  | {
      status: 'ok';
      entry: SharedNotebookEntry;
      role: SharedRole;
      hasPendingProposal: boolean;
      context: SharedEntryContext;
    }
  | { status: 'login_required' }
  | { status: 'not_requested' }
  | { status: 'pending' }
  | { status: 'invited'; requestId: string }
  | { status: 'denied' };

export interface ScheduleLinkResult {
  scheduleSubject: string | null;
}

export interface DetectClassResult {
  occurrence: ClassOccurrence | null;
  // true when the class was found by the course name (not yet
  // linked to the timetable): the client must save the link by POST.
  matchedByName?: boolean;
}

// Grade components that are not tasks (weekly seminars, participation,
// behaviour...). The `grade` already comes aggregated from the server.
export type GradeAggregation = 'AVERAGE' | 'BEST_OF' | 'DROP_LOWEST';

export interface GradeEntry {
  id: string;
  label: string | null;
  grade: number;
  date: string | null;
}

export interface GradeComponent {
  id: string;
  areaId: string;
  periodId: string;
  name: string;
  weightPercentage: number;
  aggregation: GradeAggregation;
  bestOfCount: number | null;
  expectedEntries: number | null;
  grade: number | null;
  entries: GradeEntry[];
}

export interface GradeComponentInput {
  name: string;
  weightPercentage: number;
  aggregation: GradeAggregation;
  bestOfCount?: number;
  expectedEntries?: number | null;
}

// Change proposed by an EDITOR to a shared entry (text only).
export interface ChangeProposalFields {
  title?: string;
  textContent?: string;
  usefulLinks?: UsefulLink[];
}

export interface ChangeProposal {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  note: string | null;
  payload: ChangeProposalFields;
  createdAt: string;
  proposedBy: { id: string; name: string | null; email: string; avatarUrl: string | null };
}

export type FocusEffectStatus = 'not_enough_data' | 'no_variation' | 'inconclusive' | 'clear';

// Effect of a factor (focus or interest) on the grade, in scale points for
// each extra point of the factor.
export interface FactorEffect {
  status: FocusEffectStatus;
  sampleSize: number;
  gradePointsPerPoint: number | null;
  rangeGradePoints: { low: number; high: number } | null;
}

export interface FocusEffect {
  focus: FactorEffect & { minSamplesNeeded: number; excludedUnrated: number };
  interest: FactorEffect & { minSamplesNeeded: number; minAreasNeeded: number; areasMissingInterest: number };
  scale: { min: number; max: number };
}

// Average focus (1 to 5) and average grade (% of the scale) of a week.
export interface FocusTrendWeek {
  weekStart: string;
  avgFocus: number | null;
  ratedMinutes: number;
  avgGradePercent: number | null;
  gradedTasks: number;
}

// One dot per graded task: average focus before the deadline against the grade.
export interface FocusScatterPoint {
  taskId: string;
  title: string;
  areaName: string;
  date: string;
  avgFocus: number;
  ratedMinutes: number;
  gradePercent: number;
}

// Wellbeing (Phase 7): daily record of mood and medication.
export interface MoodLog {
  date: string; // YYYY-MM-DD
  mood: number;
  energy: number | null;
  stress: number | null;
  note: string | null;
}

export interface UpsertMoodInput {
  mood: number;
  energy?: number;
  stress?: number;
  note?: string;
}

// DAILY = fixed times with a reminder; AS_NEEDED = "if needed", logged
// per intake. Mirrors the Prisma enums.
export type MedicationSchedule = 'DAILY' | 'AS_NEEDED';

export interface Medication {
  id: string;
  name: string;
  dosage: string | null;
  schedule: MedicationSchedule;
  // Minutes since midnight of each daily intake (empty for AS_NEEDED).
  times: number[];
  remindersEnabled: boolean;
  active: boolean;
}

export interface MedicationInput {
  name: string;
  dosage?: string;
  schedule?: MedicationSchedule;
  times: number[];
  remindersEnabled?: boolean;
}

// "If needed" intake logged by the user.
export interface MedicationIntake {
  id: string;
  medicationId: string;
  name: string;
  takenAt: string;
  dose: string | null;
  note: string | null;
}

export interface MedicationIntakeInput {
  medicationId: string;
  takenAt: string;
  dose?: string;
  note?: string;
}

// Medication legal notice: must be accepted (current version) before use.
export interface MedicationDisclaimerStatus {
  version: number;
  acceptedVersion: number | null;
  acceptedAt: string | null;
  acceptedLocale: string | null;
  accepted: boolean;
}


export interface MedicationDaySlot {
  medicationId: string;
  name: string;
  dosage: string | null;
  slotMinutes: number;
  taken: boolean;
}

export type CorrelationStrength = 'none' | 'weak' | 'moderate' | 'strong';

export type CorrelationResult =
  | { kind: 'not_enough_data'; sampleSize: number }
  | { kind: 'no_variation'; sampleSize: number }
  | { kind: 'ok'; sampleSize: number; r: number; strength: CorrelationStrength };

export interface WellbeingInsights {
  windowDays: number;
  loggedDays: number;
  averageMood: number | null;
  moodVsFocus: CorrelationResult;
  moodVsStudyMinutes: CorrelationResult;
  energyVsFocus: CorrelationResult;
  stressVsFocus: CorrelationResult;
  burnout: BurnoutResult;
}

export type BurnoutSignal = 'moodDrop' | 'energyDrop' | 'stressRise' | 'loadHeld';

// Last week vs the 3 before (see backend/src/wellbeing/burnout.util.ts).
export type BurnoutResult =
  | { kind: 'not_enough_data'; recentLogs: number; baselineLogs: number }
  | { kind: 'ok'; signals: BurnoutSignal[] }
  | {
      kind: 'warning';
      signals: BurnoutSignal[];
      recentMood: number;
      baselineMood: number;
      recentStudyMinutesPerDay: number;
      baselineStudyMinutesPerDay: number;
    };

// Pad (dontpad-style block, /pad/<slug>). version 0 = never saved yet.
export interface PadView {
  slug: string;
  content: string;
  version: number;
  updatedAt: string | null;
  // Locked: everyone reads, only the account that locked it edits.
  locked: boolean;
  lockedByMe: boolean;
  // Character limit for whoever is asking (without account it is lower); null = the normal one.
  maxLength: number | null;
}

// ClassGroup (Phase 7): group with representative, notes, files and announcements.
export type ClassGroupRole = 'REPRESENTATIVE' | 'MEMBER';

export interface ClassGroupSummary {
  id: string;
  name: string;
  description: string | null;
  memberCount: number;
  myRole: ClassGroupRole;
  // Most recent announcement (ISO) or null; see lib/classGroupSeen.ts.
  latestAnnouncementAt: string | null;
}

// Convite direto pendente (GET /classes/invites).
export interface ClassGroupInvite {
  id: string;
  createdAt: string;
  classGroupName: string;
  memberCount: number;
  invitedByName: string | null;
}

export interface ClassGroupMember {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
  role: ClassGroupRole;
  joinedAt: string;
  /** Links Members to Social: friend, pending request or can be added. */
  friendStatus: 'NONE' | 'FRIEND' | 'REQUESTED' | 'INCOMING' | 'BLOCKED';
}

export interface ClassGroupDetail {
  id: string;
  name: string;
  description: string | null;
  inviteCode: string;
  membersCanEditNotes: boolean;
  myRole: ClassGroupRole;
  canEditNotes: boolean;
  members: ClassGroupMember[];
}

export interface ClassGroupAnnouncement {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  authorName: string | null;
}

export interface ClassGroupNoteSummary {
  id: string;
  title: string;
  updatedAt: string;
  updatedByName: string | null;
}

export interface ClassGroupNote extends ClassGroupNoteSummary {
  content: string;
  version: number;
  createdById: string | null;
}

// Same shape the Notebook attachment preview uses (AttachmentActions).
// GET /tasks/:taskId/attachments. url = signed download link (short-lived).
export interface TaskAttachment {
  id: string;
  originalFileName: string;
  extension: string;
  sizeBytes: number;
  createdAt: string;
  url: string | null;
}

export interface ClassGroupFile {
  id: string;
  originalFileName: string;
  extension: string;
  sizeBytes: number;
  createdAt: string;
  uploadedById: string | null;
  uploadedByName: string | null;
  url: string | null;
}

// GET /classes/:id/packs: task packs shared with the class group.
export interface ClassGroupPack {
  id: string;
  packId: string;
  name: string;
  code: string;
  itemCount: number;
  ownerName: string | null;
  sharedById: string;
  createdAt: string;
}

export interface ClassGroupLinkedArea {
  id: string;
  userId: string;
  ownerName: string | null;
  areaId: string;
  areaName: string;
  areaColor: string | null;
  entryCount: number;
}

export interface ClassGroupLinkedEntrySummary {
  id: string;
  title: string;
  entryType: NotebookEntryType;
  classNumber: number | null;
  date: string;
}

export interface ClassGroupLinkedEntry {
  ownerName: string | null;
  entry: SharedNotebookEntry;
}

// Row of the pad moderation (only admins see who saved last).
export interface AdminPadRow {
  slug: string;
  length: number;
  preview: string;
  updatedAt: string;
  updatedBy: { id: string; name: string | null; email: string } | null;
  // Save without account: IP hash (never the IP) to spot spam from the same origin.
  updatedByIpHash: string | null;
  sourceBlocked: boolean;
  lockedBy: { id: string; name: string | null; email: string } | null;
}

// Origin without account that an admin blocked from saving pads.
export interface AdminBlockedPadSource {
  ipHash: string;
  createdAt: string;
  blockedBy: { id: string; name: string | null; email: string } | null;
  // Pads cuja ultima gravacao veio desta origem.
  padCount: number;
}

export interface ClassGroupNoteSearchResult {
  id: string;
  title: string;
  classGroupId: string;
  classGroupName: string;
}

// GET /wellbeing/medications/history: tomas marcadas vs tomadas.
export interface MedicationHistory {
  from: string;
  to: string;
  days: { date: string; scheduled: number; taken: number }[];
  medications: {
    id: string;
    name: string;
    schedule: 'DAILY' | 'AS_NEEDED';
    scheduled: number;
    taken: number;
    asNeeded: number;
  }[];
  totals: { scheduled: number; taken: number; asNeeded: number };
}

export type BloodDonationType = 'WHOLE_BLOOD' | 'PLASMA' | 'PLATELETS';

export interface BloodDonation {
  id: string;
  date: string; // YYYY-MM-DD
  type: BloodDonationType;
  location: string | null;
  note: string | null;
}

// Personal note (/notes), with an optional reminder.
export interface PersonalNote {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  remindAt: string | null;
  remindedAt: string | null;
  doneAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// Risk of failing per course (GET /course-risk). Mirrors CourseRisk in
// backend/src/approval-rules/approval-rules.types.ts.
export type ApprovalTrack = 'CONTINUOUS' | 'EXAM' | 'RESIT';
export type RiskLevel = 'low' | 'medium' | 'high' | 'extreme';
export type RiskReasonCode =
  | 'COMPONENT_BELOW_MIN'
  | 'TOO_MANY_BELOW_SECOND_THRESHOLD'
  | 'IMPOSSIBLE_ON_REMAINING'
  | 'HIGH_NEED_ON_REMAINING'
  | 'LOW_AVERAGE_SO_FAR'
  | 'LOW_STUDY_TIME'
  | 'ABSENCE_NEAR_LIMIT'
  | 'ABSENCE_OVER_LIMIT'
  | 'POSTPONED_TASKS'
  | 'TEACHER_HISTORY_LOWER'
  | 'CUSTOM_RULE_VIOLATED'
  | 'ONLY_EXAM_TRACK_LEFT'
  | 'REMAINING_UNCERTAINTY'
  | 'REMAINING_UNCERTAINTY_MIN'
  | 'REMAINING_UNCERTAINTY_BASIC';

export interface RiskReason {
  code: RiskReasonCode;
  params: Record<string, string | number>;
}

export interface CourseRisk {
  areaId: string;
  areaName: string;
  colorHex: string;
  score: number;
  level: RiskLevel;
  track: ApprovalTrack;
  reasons: RiskReason[];
  currentAverage: number | null;
  gradedWeightPct: number;
  remainingWeightPct: number;
  neededOnRemaining: number | null;
}

// Risk summary (GET /course-risk/overview). Mirrors
// backend/src/course-risk/course-risk-overview.types.ts.
export type CourseRiskOverviewStatus = 'assessed' | 'not_enough_data';

export type CourseRiskConfidence = 'low' | 'medium' | 'high';

export interface CourseRiskOverviewRow {
  areaId: string;
  areaName: string;
  colorHex: string;
  status: CourseRiskOverviewStatus;
  risk: CourseRisk | null;
  passChancePct: number | null;
  failChancePct: number | null;
  confidence: CourseRiskConfidence | null;
  gradedWeightPct: number;
}

export interface CourseRiskSummary {
  totalCourses: number;
  assessedCourses: number;
  highRiskCourses: number;
  mediumRiskCourses: number;
  lowRiskCourses: number;
  avgPassChancePct: number | null;
  worst: { areaId: string; areaName: string; passChancePct: number } | null;
  minGradedWeightPct: number;
}

export interface CourseRiskOverview {
  courses: CourseRiskOverviewRow[];
  summary: CourseRiskSummary;
}

// Private note of the student: name of the teacher of a course (only theirs).
export interface AreaTeacherNote {
  areaId: string;
  teacherName: string;
  // Filled from the timetable; editing makes it manual.
  autoFromSchedule: boolean;
}

export const TEACHER_NAME_MAX_LENGTH = 100;

// N48: private rating of teacher and course (backend contract in
// area-ratings.types.ts). 1-5, null = not rated.
export interface AreaRating {
  areaId: string;
  teacherRating: number | null;
  courseLiking: number | null;
}

export interface RatingCourseRow {
  areaId: string;
  areaName: string;
  colorHex: string;
  teacherName: string | null;
  teacherRating: number | null;
  courseLiking: number | null;
  avgFocus: number | null;
  studiedMinutes: number;
  /** Average final grade normalized 0-1, null without grades. */
  gradeFraction: number | null;
}

export interface RatingQuadrants {
  likedGradeHigh: number;
  likedGradeLow: number;
  notLikedGradeHigh: number;
  notLikedGradeLow: number;
}

export interface RatingCorrelation {
  r: number | null;
  n: number;
  enough: boolean;
  // Why there is no r: little data or ratings all equal.
  reason?: 'insufficient' | 'no_variation' | null;
}

export interface TeacherRatingSummary {
  teacherName: string;
  courses: number;
  avgRating: number | null;
  avgGradeFraction: number | null;
}

export interface RatingStats {
  minSample: number;
  courses: RatingCourseRow[];
  quadrants: { teacher: RatingQuadrants; course: RatingQuadrants };
  correlations: {
    teacherVsGrade: RatingCorrelation;
    courseVsGrade: RatingCorrelation;
    focusVsGrade: RatingCorrelation;
    courseVsFocus: RatingCorrelation;
  };
  byTeacher: TeacherRatingSummary[];
}

export type AreaRatingField = 'teacherRating' | 'courseLiking';

export type FlashcardGrade = 'AGAIN' | 'GOOD' | 'EASY';

export interface Flashcard {
  id: string;
  areaId: string | null;
  front: string;
  back: string;
  dueAt: string;
  intervalDays: number;
  ease: number;
  reps: number;
  lapses: number;
  createdAt: string;
}

export type MedicationReminderState = 'taken' | 'reminded' | 'due' | 'upcoming' | 'missed';

export interface MedicationReminderSlotStatus {
  slotMinutes: number;
  state: MedicationReminderState;
  remindedAt: string | null;
  // Second (and last) reminder, if it was sent.
  followUpRemindedAt: string | null;
  takenAt: string | null;
}

export interface MedicationReminderStatus {
  windowMinutes: number;
  medications: { medicationId: string; slots: MedicationReminderSlotStatus[] }[];
}
