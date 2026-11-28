import { lazy } from 'react';

// Dashboard cards loaded on demand (React.lazy): each one becomes its
// own chunk, so the first page render no longer downloads the
// code of 15 cards + the import modal (which drags in the spreadsheet
// library) before showing the GPA and the tasks table.
export const TodayCard = lazy(() => import('./TodayCard'));
export const UpcomingTasksCard = lazy(() => import('./UpcomingTasksCard'));
export const AtRiskTasksCard = lazy(() => import('./AtRiskTasksCard'));
export const DeadlineOverlapCard = lazy(() => import('./DeadlineOverlapCard'));
export const AreaBreakdownCard = lazy(() => import('./AreaBreakdownCard'));
export const StudyActivityCard = lazy(() => import('./StudyActivityCard'));
export const StudyCapacityCard = lazy(() => import('./StudyCapacityCard'));
export const CourseForecastCard = lazy(() => import('./CourseForecastCard'));
export const GradeProjectionCard = lazy(() => import('./GradeProjectionCard'));
export const FocusEffectCard = lazy(() => import('./FocusEffectCard'));
export const ExamCountdownCard = lazy(() => import('./ExamCountdownCard'));
export const TestGapsCard = lazy(() => import('./TestGapsCard'));
export const StaleTasksCard = lazy(() => import('./StaleTasksCard'));
export const TimeByAreaCard = lazy(() => import('./TimeByAreaCard'));
export const EstimationAccuracyCard = lazy(() => import('./EstimationAccuracyCard'));
export const DeadlineComplianceCard = lazy(() => import('./DeadlineComplianceCard'));
export const WeekdayLoadCard = lazy(() => import('./WeekdayLoadCard'));
export const ProcrastinationWeekdayCard = lazy(() => import('./ProcrastinationWeekdayCard'));
export const TargetVsRealCard = lazy(() => import('./TargetVsRealCard'));
export const ProductivityByTypeCard = lazy(() => import('./ProductivityByTypeCard'));
export const DifficultyVsGradeCard = lazy(() => import('./DifficultyVsGradeCard'));
export const WeightVsGradeCard = lazy(() => import('./WeightVsGradeCard'));
export const FailingRiskCard = lazy(() => import('./FailingRiskCard'));
export const RatingsSummaryCard = lazy(() => import('./RatingsSummaryCard'));
export const PlanScenarioCard = lazy(() => import('./PlanScenarioCard'));
export const GradeNeededCalculator = lazy(() => import('./GradeNeededCalculator'));
export const TaskImportModal = lazy(() => import('./TaskImportModal'));
export const PackUpdatesCard = lazy(() => import('./PackUpdatesCard'));
export const MoneySnapshotCard = lazy(() => import('./MoneySnapshotCard'));
export const WeeklyChallengeCard = lazy(() => import('./WeeklyChallengeCard'));
export const StatusSummaryCard = lazy(() => import('./StatusSummaryCard'));
export const AreaConsistencyCard = lazy(() => import('./AreaConsistencyCard'));
export const XpLevelCard = lazy(() => import('./XpLevelCard'));
export const TypeBalanceCard = lazy(() => import('./TypeBalanceCard'));
export const EctsWorkloadCard = lazy(() => import('./EctsWorkloadCard'));
