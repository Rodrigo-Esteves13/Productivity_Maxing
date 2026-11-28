import { Suspense } from 'react';
import GpaSummary from './GpaSummary';
import PeriodProgressBar from './PeriodProgressBar';
import OverloadAlertCard from './OverloadAlertCard';
import MissingGradeCard from './MissingGradeCard';
import OnboardingChecklist from './OnboardingChecklist';
import DashboardCardGrid from './DashboardCardGrid';
import ProgramsOverviewCard from './ProgramsOverviewCard';
import CreditsAccumulatedCard from './CreditsAccumulatedCard';
import PlanModeBanner from './PlanModeBanner';
import ExamModePanel from './ExamModePanel';
import { GradeNeededCalculator } from './lazyCards';
import InstallAppCard from '../../pwa/InstallAppCard';
import { DashboardDataContext } from '../../context/dashboard-data-context';
import type { DashboardPageState } from '../../hooks/useDashboardPage';

// Everything above the table: warnings, summary and analysis cards.
export default function DashboardOverview({ page }: { page: DashboardPageState }) {
  const {
    tasks, academicTasks, academicAreas, cardVisibility, activeProgram, activePeriod,
    isViewingAllPeriods, isExamMode, isPlanMode, isStale,
  } = page;
  const isReady = !page.isLoading && !page.error;

  return (
    <>
      <InstallAppCard />

      {isPlanMode && <PlanModeBanner onTurnOff={() => page.setIsPlanMode(false)} />}

      {isExamMode && isReady && (
        <ExamModePanel tasks={academicTasks} areas={academicAreas} onTurnOff={() => page.setIsExamMode(false)} />
      )}

      {!isExamMode && <GpaSummary showCreditSimulator={page.widgets.visibility.creditSimulator} />}

      {cardVisibility.creditsAccumulated && <CreditsAccumulatedCard />}

      {cardVisibility.programsOverview && <ProgramsOverviewCard />}

      {/* isStale: the period is already the new one but the tasks are not yet. */}
      {cardVisibility.periodProgress && isReady && !isStale && !isViewingAllPeriods && activePeriod && (
        <PeriodProgressBar period={activePeriod} tasks={academicTasks} />
      )}

      {!isExamMode && isReady && <OnboardingChecklist taskCount={tasks.length} />}

      {cardVisibility.missingGrade && isReady && academicAreas.length > 0 && (
        <MissingGradeCard areas={academicAreas} />
      )}

      {cardVisibility.overloadAlert && isReady && academicTasks.length > 0 && (
        <OverloadAlertCard tasks={page.cardTasks} areas={academicAreas} />
      )}

      {/*
        Masonry in JS (MasonryGrid): each card goes to the shortest
        column and the last one of each column stretches to the bottom, so the
        two columns always end at the same height, whether the Dashboard has 3 or
        14 visible cards. A card with no data (renders null) takes no
        place. With CSS multi-column this was not possible: there is no
        way to stretch the last item of each column.
      */}
      {isReady && (
        <DashboardDataContext.Provider value={page.cardData}>
          <DashboardCardGrid visibility={cardVisibility} order={page.widgetOrder.order} />
        </DashboardDataContext.Provider>
      )}

      {cardVisibility.gradeCalculator && isReady && academicAreas.length > 0 && activeProgram && (
        <div className="mb-6">
          <Suspense fallback={null}>
            <GradeNeededCalculator
              tasks={academicTasks}
              areas={academicAreas}
              scale={activeProgram.gradeScale}
            />
          </Suspense>
        </div>
      )}
    </>
  );
}
