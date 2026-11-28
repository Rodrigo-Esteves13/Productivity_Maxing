import { lazy, Suspense, useState } from 'react';
import FooterBrand from './FooterBrand';
import FooterLinkGroup, { type FooterLinkItem } from './FooterLinkGroup';
import TechBadge from './TechBadge';
import FooterBottomBar from './FooterBottomBar';
import { REPO_URL, REPO_ISSUES_URL } from '../../lib/constants';
import { socialTabPath } from '../../lib/appLinks';
import { pagesInSection } from '../../lib/siteMap';
import { useAuth } from '../../context/useAuth';
import { useI18n } from '../../i18n/useI18n';

// Lazy: only loads when someone clicks "Send feedback".
const FeedbackModal = lazy(() => import('../Feedback/FeedbackModal'));

// Same sections as the trail at the top of pages (lib/siteMap.ts), so that the
// footer and the trail tell the same app organization.
const fromMap = (section: 'study' | 'life'): FooterLinkItem[] =>
  pagesInSection(section, false).map((page) => ({ label: page.labelKey, to: page.path }));

const STUDY_LINKS = fromMap('study');
const LIFE_LINKS = fromMap('life');

// Social appears via the tabs: each one is a place you go back to.
const TOGETHER_LINKS: FooterLinkItem[] = [
  { label: 'nav.classGroups', to: '/classes' },
  { label: 'social.tab.friends', to: socialTabPath('friends') },
  { label: 'social.tab.requests', to: socialTabPath('requests') },
  { label: 'nav.sharedWithMe', to: socialTabPath('shared') },
  { label: 'social.tab.mine', to: socialTabPath('mine') },
  { label: 'nav.taskPacks', to: '/task-packs' },
  { label: 'nav.pads', to: '/pad' },
];

// Without a session the app links only led to login: show the start right away.
const GET_STARTED_LINKS: FooterLinkItem[] = [
  { label: 'auth.login', to: '/login' },
  { label: 'auth.createAccount', to: '/register' },
];

const LEGAL_LINKS: FooterLinkItem[] = [
  { label: 'footer.privacy', to: '/privacy' },
  { label: 'footer.terms', to: '/terms' },
  { label: 'footer.eula', to: '/eula' },
  { label: 'footer.dmca', to: '/dmca' },
];

const STACK = ['React', 'TypeScript', 'Tailwind v4', 'NestJS', 'Prisma', 'Supabase', 'Go Agent'];

export default function Footer() {
  const { t } = useI18n();
  const { isAuthenticated } = useAuth();
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);

  const helpLinks: FooterLinkItem[] = [
    { label: 'nav.changelog', to: '/changelog' },
    { label: 'status.footerLink', to: '/status' },
    ...(isAuthenticated
      ? [
          { label: 'feedback.open', onClick: () => setIsFeedbackOpen(true) },
          { label: 'feedback.mine.title', to: '/my-feedback' },
        ]
      : []),
    { label: 'footer.issue', href: REPO_ISSUES_URL },
    { label: 'footer.repo', href: REPO_URL },
    ...(isAuthenticated
      ? [
          { label: 'nav.agent', to: '/agent' },
          { label: 'nav.developer', to: '/developer' },
        ]
      : []),
  ];

  return (
    <footer className="print-hide relative border-t border-neutral-800 bg-neutral-950">
      {/* Subtle glow line at the top of the footer, to separate it clearly from the content */}
      <div className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-violet-500/40 to-transparent" />

      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        {/* On phones the link columns go two by two instead of one
            huge list; the brand takes the whole row. */}
        <div
          className={`grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-3 ${
            isAuthenticated ? 'lg:grid-cols-[2fr_repeat(5,1fr)]' : 'lg:grid-cols-[2fr_1fr_1fr_1fr]'
          }`}
        >
          <div className="col-span-2 md:col-span-3 lg:col-span-1">
            <FooterBrand />
          </div>
          {isAuthenticated ? (
            <>
              <FooterLinkGroup title={t('map.section.study')} items={STUDY_LINKS} />
              <FooterLinkGroup title={t('map.section.together')} items={TOGETHER_LINKS} />
              <FooterLinkGroup title={t('map.section.life')} items={LIFE_LINKS} />
            </>
          ) : (
            <FooterLinkGroup title={t('footer.getStarted')} items={GET_STARTED_LINKS} />
          )}
          <FooterLinkGroup title={t('footer.help')} items={helpLinks} />
          <FooterLinkGroup title={t('footer.legal')} items={LEGAL_LINKS} />
        </div>

        <div className="mt-10 border-t border-neutral-800/80 pt-6">
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-neutral-500">
            {t('footer.builtWith')}
          </h2>
          <div className="flex flex-wrap gap-2">
            {STACK.map((tech) => (
              <TechBadge key={tech} label={tech} />
            ))}
          </div>
        </div>

        <div className="mt-8">
          <FooterBottomBar />
        </div>
      </div>

      {isFeedbackOpen && (
        <Suspense fallback={null}>
          <FeedbackModal isOpen onClose={() => setIsFeedbackOpen(false)} />
        </Suspense>
      )}
    </footer>
  );
}
