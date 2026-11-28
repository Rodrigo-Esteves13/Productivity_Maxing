import { useI18n } from '../../i18n/useI18n';
import { lazy, Suspense, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import NavLinks from './NavLinks';
import UserMenu from './UserMenu';
import MobileMenu from './MobileMenu';
import AdminMenu from './AdminMenu';
import OfflineBanner from '../../pwa/OfflineBanner';
import { MenuIcon, XIcon, SearchIcon } from '../UI/Icons';
import { useAuth } from '../../context/useAuth';
import { useSocialPending } from '../../hooks/useSocialPending';
import { OPEN_COMMAND_PALETTE_EVENT } from '../CommandPalette/CommandPaletteHost';
import { MODAL_EXIT_MS, usePresence } from '../../hooks/usePresence';

// Lazy: only loads when someone opens feedback.
const FeedbackModal = lazy(() => import('../Feedback/FeedbackModal'));

export default function Navbar() {
  const { isAuthenticated, user, logout } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const mobileMenu = usePresence(isMobileMenuOpen, MODAL_EXIT_MS);
  // Requests/invites awaiting a response: number next to Social, so
  // an invite to a note does not go unnoticed.
  const socialPending = useSocialPending(isAuthenticated)?.total ?? 0;

  // The role now comes directly from the real user data (AuthContext),
  // instead of decoding the JWT by hand.
  const role = user?.role;

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <nav className="print-hide bg-neutral-950 border-b border-neutral-800 text-white sticky top-0 z-50">
      <OfflineBanner />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <div className="flex-shrink-0 whitespace-nowrap">
            <Link
              to={isAuthenticated ? "/dashboard" : "/"}
              className="text-xl font-bold tracking-wider text-violet-500 hover:text-violet-400 transition-colors"
            >
              Productivity Maxing
            </Link>
          </div>

          {/* 2. Normal links + Admin dropdown, only from md up. On
              mobile this was always open and did not fit (Areas/Users
              never hid), so it now lives in MobileMenu. The 4
              admin links are no longer loose in the bar (that was what
              blew up the width on laptop screens, ~1280-1366px);
              they now live behind a single "Admin" trigger (AdminMenu). */}
          <div className="hidden xl:flex items-center gap-4">
            {isAuthenticated && <NavLinks currentPath={location.pathname} socialPending={socialPending} />}

            {role === 'ADMIN' && <AdminMenu currentPath={location.pathname} />}
          </div>

          {/* 3. User menu + hamburger button on mobile */}
          <div className="flex items-center gap-2">
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => window.dispatchEvent(new CustomEvent(OPEN_COMMAND_PALETTE_EVENT))}
                aria-label={t('nav.palette')}
                title={t('nav.search')}
                className="hidden xl:flex shrink-0 items-center gap-1.5 text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors rounded-md px-2.5 py-1.5"
              >
                <SearchIcon className="shrink-0" />
                <kbd className="hidden 2xl:inline whitespace-nowrap text-[10px] border border-neutral-700 rounded px-1 py-0.5">
                  {navigator.platform.toUpperCase().includes('MAC') ? '⌘K' : 'Ctrl+K'}
                </kbd>
              </button>
            )}
            {isAuthenticated ? (
              <UserMenu user={user} onLogout={handleLogout} />
            ) : (
              <Link
                to="/login"
                className="rounded-md px-3 py-1.5 text-sm font-medium text-neutral-200 hover:bg-neutral-800 hover:text-white transition-colors"
              >
                {t('ui.logIn')}
              </Link>
            )}

            {isAuthenticated && (
              <button
                type="button"
                onClick={() => setIsMobileMenuOpen((prev) => !prev)}
                aria-label={isMobileMenuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
                aria-expanded={isMobileMenuOpen}
                className="relative xl:hidden inline-flex h-11 w-11 items-center justify-center rounded-md text-neutral-300 hover:bg-neutral-800 hover:text-white transition-colors"
              >
                {isMobileMenuOpen ? <XIcon /> : <MenuIcon />}
                {socialPending > 0 && !isMobileMenuOpen && (
                  <span aria-hidden="true" className="absolute right-2 top-2 h-2 w-2 rounded-full bg-violet-500" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {isAuthenticated && mobileMenu.mounted && (
        <MobileMenu
          state={mobileMenu.state}
          currentPath={location.pathname}
          isAdmin={role === 'ADMIN'}
          socialPending={socialPending}
          onNavigate={() => setIsMobileMenuOpen(false)}
          onOpenFeedback={() => {
            setIsMobileMenuOpen(false);
            setIsFeedbackOpen(true);
          }}
        />
      )}
      {isAuthenticated && isFeedbackOpen && (
        <Suspense fallback={null}>
          <FeedbackModal isOpen onClose={() => setIsFeedbackOpen(false)} />
        </Suspense>
      )}
    </nav>
  );
}