import { socialTabPath } from '../../lib/appLinks';
import { pagesInSection, type SiteSection } from '../../lib/siteMap';

export interface NavItem {
  to: string;
  labelKey: string;
}

// A single list per menu: the bar (NavLinks), the mobile panel (MobileMenu),
// the account menu (UserMenu) and the admin one each read their own copy, and
// mobile had already ended up without Weekly review and Changelog. The mobile panel and the
// account menu group by section from the map (navGroups).
export const MAIN_NAV: NavItem[] = [
  { to: '/dashboard', labelKey: 'nav.dashboard' },
  { to: '/tasks', labelKey: 'nav.tasks' },
  { to: '/focus', labelKey: 'nav.focus' },
  { to: '/schedule', labelKey: 'nav.schedule' },
  { to: '/notebook', labelKey: 'nav.notebook' },
  { to: '/classes', labelKey: 'nav.classGroups' },
  { to: '/areas', labelKey: 'nav.areas' },
];

export const SOCIAL_PATH = '/social';

export interface NavGroup {
  section: SiteSection;
  items: NavItem[];
}

// Map sections that go into the menus: legal lives in the footer and admin
// has its own menu.
const MENU_SECTIONS: SiteSection[] = ['study', 'together', 'life', 'account', 'help'];

// Pages the top bar already shows (they would be repeated in the account menu).
export const BAR_PATHS: ReadonlySet<string> = new Set([...MAIN_NAV.map((item) => item.to), SOCIAL_PATH]);

/**
 * The pages per section, in the same order as the trail and the footer
 * (lib/siteMap.ts). The mobile panel shows everything; the account menu removes what
 * is already in the bar.
 */
export function navGroups(exclude: ReadonlySet<string> = new Set()): NavGroup[] {
  return MENU_SECTIONS.map((section) => ({
    section,
    items: pagesInSection(section, false)
      .filter((page) => !exclude.has(page.path))
      .map((page) => ({ to: page.path, labelKey: page.labelKey })),
  })).filter((group) => group.items.length > 0);
}

export const ADMIN_NAV: NavItem[] = [
  { to: '/users', labelKey: 'nav.admin.users' },
  { to: '/task-types', labelKey: 'nav.admin.taskTypes' },
  { to: '/security', labelKey: 'nav.admin.security' },
  { to: '/appeals', labelKey: 'nav.admin.appeals' },
  { to: '/feedback', labelKey: 'nav.admin.feedback' },
  { to: '/friend-code-requests', labelKey: 'nav.admin.friendCodes' },
  { to: '/pads-admin', labelKey: 'nav.admin.pads' },
];

// With unanswered requests, the Social link opens their tab right away.
export function socialNavTarget(pending: number): string {
  return pending > 0 ? socialTabPath('requests') : SOCIAL_PATH;
}

// Sub-pages (e.g. /social/friends/...) also mark the link.
export function isNavActive(currentPath: string, to: string): boolean {
  return currentPath === to || currentPath.startsWith(`${to}/`);
}
