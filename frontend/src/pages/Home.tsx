import { useNavigate } from 'react-router-dom';
import PageLayout from '../components/Layout/PageLayout';
import Button from '../components/UI/Button';
import FaqSection from '../components/Home/FaqSection';
import StickyMobileCta from '../components/Home/StickyMobileCta';
import useSeo from '../hooks/useSeo';
import { useI18n } from '../i18n/useI18n';

const HOME_DESCRIPTION =
  'Free task and grade tracker for academic life. Organize subjects into Areas, track deadlines and ' +
  'difficulty, and compare target vs real grades - with optional Google Calendar sync.';

// Module-level constant so the reference (and its string content) stays
// stable across renders - useSeo compares jsonLd by value, so this avoids
// re-running the head-mutation effect on every Home re-render for no reason.
const HOME_JSON_LD = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'Productivity Maxing',
  applicationCategory: 'ProductivityApplication',
  operatingSystem: 'Web',
  description: HOME_DESCRIPTION,
  offers: {
    '@type': 'Offer',
    price: '0',
    priceCurrency: 'EUR',
  },
});

// Public homepage. Required for Google OAuth (brand verification):
// there must be a public homepage, on the same domain as the app, that describes
// the functionality and links Privacy Policy + Terms (the Footer already handles that).
export default function Home() {
  const { t } = useI18n();
  useSeo({
    description: HOME_DESCRIPTION,
    path: '/',
    jsonLd: HOME_JSON_LD,
  });
  const navigate = useNavigate();

  return (
    <PageLayout>
      <div className="flex flex-col items-center text-center py-16 sm:py-24">
        <h1 className="text-4xl sm:text-5xl font-bold text-white tracking-tight">
          Productivity <span className="text-violet-400">Maxing</span>
        </h1>
        <p className="mt-5 max-w-xl text-neutral-400 text-lg">
          {t('ui.taskAndGradeTrackerFor')}
        </p>

        <div id="hero-cta" className="mt-8 flex flex-wrap items-center justify-center gap-4">
          <Button size="lg" onClick={() => navigate('/register')}>
            {t('ui.getStartedForFree')}
          </Button>
          <Button variant="secondary" size="lg" onClick={() => navigate('/login')}>
            {t('ui.logIn')}
          </Button>
        </div>

        <div className="mt-16 grid grid-cols-1 sm:grid-cols-3 gap-6 max-w-4xl w-full text-left">
          <div className="bg-neutral-900/50 border border-neutral-800 rounded-xl p-6">
            <h3 className="font-semibold text-white mb-1">{t('ui.areasTasks')}</h3>
            <p className="text-sm text-neutral-400">
              {t('ui.groupYourWorkBySubject')}
            </p>
          </div>
          <div className="bg-neutral-900/50 border border-neutral-800 rounded-xl p-6">
            <h3 className="font-semibold text-white mb-1">{t('ui.gradesDeadlines')}</h3>
            <p className="text-sm text-neutral-400">
              {t('ui.setATargetGradeAnd')}
            </p>
          </div>
          <div className="bg-neutral-900/50 border border-neutral-800 rounded-xl p-6">
            <h3 className="font-semibold text-white mb-1">{t('ui.streaksProgress')}</h3>
            <p className="text-sm text-neutral-400">
              {t('ui.aDashboardThatKeepsTrack')}
            </p>
          </div>
        </div>

        <FaqSection />
      </div>

      {/* Outside the centred text <div> on purpose. It is fixed, it must not
          inherit/be affected by the flow layout of the hero above it. */}
      <StickyMobileCta />
    </PageLayout>
  );
}
