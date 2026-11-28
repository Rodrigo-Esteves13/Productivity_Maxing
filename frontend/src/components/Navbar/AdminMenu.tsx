import { useEffect, useRef, useState } from 'react';
import PrefetchLink from '../UI/PrefetchLink';
import { ADMIN_NAV } from './navItems';
import { ShieldIcon, ChevronDownIcon } from '../UI/Icons';
import { useI18n } from '../../i18n/useI18n';
import { MODAL_EXIT_MS, usePresence } from '../../hooks/usePresence';

interface AdminMenuProps {
  currentPath: string;
}

// The admin links were rendered loose in the Navbar, each with the
// same repeated block of yellow classes. Grouped here, with the same
// dropdown pattern UserMenu already uses (ref + click-outside), this
// stops eating fixed width in the main bar and becomes a single
// trigger, like the rest of the menu (same height, same spacing).
// The list is the same as the mobile panel (ADMIN_NAV in navItems.ts).
export default function AdminMenu({ currentPath }: AdminMenuProps) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const { mounted, state } = usePresence(isOpen, MODAL_EXIT_MS);

  const isAnyActive = ADMIN_NAV.some((link) => currentPath.startsWith(link.to));

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setIsOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
          isAnyActive
            ? 'text-amber-400 bg-amber-400/10'
            : 'text-amber-400 hover:bg-neutral-800'
        }`}
      >
        <ShieldIcon className="h-4 w-4" />
        {t('nav.admin')}
        <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform duration-[var(--duration-fast)] ease-smooth-out ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {mounted && (
        <div
          role="menu"
          data-state={state}
          className="motion-dropdown data-[state=closed]:opacity-0 data-[state=closed]:scale-[0.99] data-[state=closed]:duration-[var(--duration-quick)] data-[state=closed]:pointer-events-none origin-top-left absolute left-0 mt-2 w-max min-w-44 max-w-[min(20rem,calc(100vw-1rem))] overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900 shadow-2xl z-50"
        >
          {ADMIN_NAV.map((link) => {
            const isActive = currentPath.startsWith(link.to);
            return (
              <PrefetchLink
                key={link.to}
                to={link.to}
                role="menuitem"
                onClick={() => setIsOpen(false)}
                aria-current={isActive ? 'page' : undefined}
                className={`block px-4 py-2.5 text-sm font-semibold break-words transition-colors ${
                  isActive
                    ? 'text-amber-400 bg-amber-400/10'
                    : 'text-amber-400 hover:bg-neutral-800'
                }`}
              >
                {t(link.labelKey)}
              </PrefetchLink>
            );
          })}
        </div>
      )}
    </div>
  );
}
