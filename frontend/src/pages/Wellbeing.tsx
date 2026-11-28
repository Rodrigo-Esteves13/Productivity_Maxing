import PageLayout from '../components/Layout/PageLayout';
import PageHeader from '../components/Layout/PageHeader';
import MasonryGrid from '../components/UI/MasonryGrid';
import MoodCheckInCard from '../components/Wellbeing/MoodCheckInCard';
import MedicationsCard from '../components/Wellbeing/MedicationsCard';
import WellbeingInsightsCard from '../components/Wellbeing/WellbeingInsightsCard';
import MedicationHistoryCard from '../components/Wellbeing/MedicationHistoryCard';
import BloodDonationsCard from '../components/Wellbeing/BloodDonationsCard';
import BurnoutAlertCard from '../components/Wellbeing/BurnoutAlertCard';
import FocusEffectCard from '../components/Dashboard/FocusEffectCard';
import OnThisPage, { SectionAnchor } from '../components/Layout/OnThisPage';
import useDocumentTitle from '../hooks/useDocumentTitle';
import { useMoodToday } from '../hooks/useMoodToday';
import { useMedications } from '../hooks/useMedications';
import { useWellbeingInsights } from '../hooks/useWellbeingInsights';
import { useI18n } from '../i18n/useI18n';

// Wellbeing: daily mood check-in, medication and what mood has to do
// with focus (and focus with grades, existing Dashboard card).
// "On this page" goes straight to medication, without scrolling past mood on mobile.
const SECTIONS = [
  { id: 'mood', labelKey: 'wellbeing.mood.title' },
  { id: 'medication', labelKey: 'wellbeing.meds.title' },
  { id: 'medication-history', labelKey: 'wellbeing.history.title' },
  { id: 'blood', labelKey: 'wellbeing.blood.title' },
  { id: 'insights', labelKey: 'wellbeing.insights.title' },
  { id: 'focus-grades', labelKey: 'focusEffect.title' },
];

export default function Wellbeing() {
  const { t } = useI18n();
  useDocumentTitle(t('nav.wellbeing'));
  const mood = useMoodToday();
  const meds = useMedications();
  // Recalculates the correlations after saving or deleting the mood of a day. The
  // backend only crosses mood and study sessions: medication and donations are not
  // part of the insights.
  const { insights, isLoading, error, reload: reloadInsights } = useWellbeingInsights(String(mood.version));

  return (
    <PageLayout>
      <PageHeader title={t('nav.wellbeing')} description={t('wellbeing.description')} />
      <OnThisPage className="mb-4" items={SECTIONS.map((section) => ({ id: section.id, label: t(section.labelKey) }))} />
      <BurnoutAlertCard burnout={insights?.burnout} />
      <MasonryGrid stretchLast={false}>
        <SectionAnchor id="mood"><MoodCheckInCard mood={mood} /></SectionAnchor>
        <SectionAnchor id="medication"><MedicationsCard meds={meds} /></SectionAnchor>
        <SectionAnchor id="medication-history"><MedicationHistoryCard refreshKey={meds.version} /></SectionAnchor>
        <SectionAnchor id="blood"><BloodDonationsCard /></SectionAnchor>
        <SectionAnchor id="insights"><WellbeingInsightsCard insights={insights} isLoading={isLoading} error={error} onRetry={reloadInsights} /></SectionAnchor>
        <SectionAnchor id="focus-grades"><FocusEffectCard /></SectionAnchor>
      </MasonryGrid>
    </PageLayout>
  );
}
