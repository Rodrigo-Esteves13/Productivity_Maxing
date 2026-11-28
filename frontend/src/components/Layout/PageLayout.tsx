import { lazy, Suspense, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Navbar } from '../Navbar';
import { Footer } from '../Footer';
import { useAuth } from '../../context/useAuth';
import { useOverdueCheckins } from '../../hooks/useOverdueCheckins';
import AcademicSelectors from './AcademicSelectors';
import SkipToContentLink from '../UI/SkipToContentLink';
import ScrollProgressBar from '../UI/ScrollProgressBar';
import BackToTopButton from '../UI/BackToTopButton';
import PageTrail from './PageTrail';

// Only the routes listed below change with the active program/period
// - everywhere else (Focus, Profile, Developer, Agent,
// Areas, admin pages, ...) the Program/Period pickers up top would just
// sit there doing nothing, or worse, look like they filter content that
// isn't actually scoped by them.
// Lazy: only loads when there is an overdue task to confirm.
const OverdueCheckinModal = lazy(() => import('../Tasks/OverdueCheckinModal'));

const ROUTES_WITH_ACADEMIC_SELECTORS = [
  '/dashboard',
  '/tasks',
  '/notebook',
  '/ratings',
  '/risk',
  '/report-card',
  '/period-review',
];

interface PageLayoutProps {
  children: ReactNode;
}

export default function PageLayout({ children }: PageLayoutProps) {
  const { isAuthenticated, user } = useAuth();
  const { pathname } = useLocation();
  const showAcademicSelectors =
    isAuthenticated && ROUTES_WITH_ACADEMIC_SELECTORS.includes(pathname);

  // It lives here (instead of in each individual page) precisely because
  // PageLayout is the only point common to all authenticated pages.
  // This guarantees the overdue task check-in always fires, whichever
  // page the user is on when the day changed.
  const { currentTask, pendingTasks, isAnswering, hasError, answer, dismiss } =
    useOverdueCheckins(isAuthenticated ? user?.id : null);

  return (
    <div className="min-h-screen bg-neutral-950 text-white flex flex-col">
      <SkipToContentLink />
      <ScrollProgressBar />
      <Navbar />
      {/* id + tabIndex: target for SkipToContentLink and for focus to land
          on after route changes without a visible outline ring stuck on
          it forever (browsers only show :focus-visible on keyboard-driven
          focus, so a click-driven scroll-to-top doesn't get one). */}
      <main
        id="main-content"
        tabIndex={-1}
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full flex-1 scroll-mt-16 focus:outline-none"
      >
        <PageTrail />
        {showAcademicSelectors && (
          <div className="print-hide">
            <AcademicSelectors />
          </div>
        )}
        {/* When changing section (/tasks -> /schedule) the content enters with a
            short fade; changing only a parameter (/tasks/1 -> /tasks/2) does not
            remount anything. */}
        <div key={pathname.split('/')[1]} className="motion-page">
          {children}
        </div>
      </main>
      <Footer />
      <BackToTopButton />

      {currentTask && (
        <Suspense fallback={null}>
          <OverdueCheckinModal
            key={currentTask.id}
            task={currentTask}
            queueLength={pendingTasks.length}
            isAnswering={isAnswering}
            onAnswer={answer}
            hasError={hasError}
            onDismiss={dismiss}
          />
        </Suspense>
      )}
    </div>
  );
}
