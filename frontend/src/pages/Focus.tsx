import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import MasonryGrid from '../components/UI/MasonryGrid';
import StudySessionWidget from '../components/Study/StudySessionWidget';
import BestTimesHeatmap from '../components/Study/BestTimesHeatmap';
import DistractionStatsCard from '../components/Study/focus/DistractionStatsCard';
import TodayBlocks from '../components/Study/focus/TodayBlocks';
import DayProgressCard from '../components/Study/focus/DayProgressCard';
import StudyNowHint from '../components/Study/focus/StudyNowHint';
import SessionHistoryCard from '../components/Study/focus/SessionHistoryCard';
import AmbientSoundCard from '../components/Study/focus/AmbientSoundCard';
import { useDistractionStats } from '../hooks/useDistractionStats';
import { useStudyDataKey } from '../hooks/useSessionEndKey';
import { useStudyPlan } from '../hooks/useStudyPlan';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useI18n } from '../i18n/useI18n';

export default function Focus() {
  const { t } = useI18n();
  useDocumentTitle(t('nav.focus'));
  // A single plan request, shared by the day progress and the blocks.
  const { plan, isLoading, error } = useStudyPlan(1);
  // A single request for the distraction statistics, shared by the card and the tip.
  // Changes on stopping a session and on fixing/deleting/adding one in the history.
  const studyKey = useStudyDataKey();
  const distraction = useDistractionStats(studyKey);

  return (
    <PageLayout>
      <PageHeader
        title={t('ui.focus')}
        description={t('ui.trackStudySessionsFollowToday')}
      />

      <div className="mb-6 space-y-3 empty:hidden">
        <StudyNowHint distractionStats={distraction.stats} />
      </div>

      {/* Masonry instead of two fixed columns: the session history is much
          taller than the rest and left a huge hole in the left
          column. Each card goes to the shortest column and the last one of
          each column stretches, so they end at the same level. Order
          matters: the active session is always first. "Due
          today" lives inside the Today card and the heatmap goes into the grid
          (compact) instead of taking the full width at the end of the page. */}
      <MasonryGrid>
        <StudySessionWidget />
        <AmbientSoundCard />
        <DayProgressCard dailyLimitMinutes={plan?.dailyLimitMinutes ?? null} />
        <TodayBlocks plan={plan} isLoading={isLoading} error={error} />
        <SessionHistoryCard />
        <BestTimesHeatmap />
        <DistractionStatsCard stats={distraction.stats} isLoading={distraction.isLoading} error={distraction.error} />
      </MasonryGrid>
    </PageLayout>
  );
}
