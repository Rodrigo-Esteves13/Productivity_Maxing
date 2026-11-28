import { socialTabPath } from './appLinks';

// App map in one place: which section each page belongs to, which page it
// is a "child" of (for the breadcrumb trail) and which other pages it works with. PageLayout
// draws the trail and the "Works with" from here, and the Breadcrumbs of
// sub-pages (class group, friend profile...) put the section in front. New page
// = one line here.

export type SiteSection = 'study' | 'together' | 'life' | 'account' | 'help' | 'legal' | 'admin';

export interface SiteLink {
  to: string;
  /** Text about what is done there (i18n key), not just the page name. */
  labelKey: string;
}

export interface SitePage {
  path: string;
  labelKey: string;
  section: SiteSection;
  /** Page above this one in the trail (e.g. Report card sits under Areas). */
  parent?: string;
  related?: SiteLink[];
  /** Admins only (the section menu hides it from others). */
  adminOnly?: boolean;
  /** Tabs in ?tab=: the active one goes at the end of the trail. */
  tabs?: Record<string, string>;
}

export const SECTION_LABEL_KEY: Record<SiteSection, string> = {
  study: 'map.section.study',
  together: 'map.section.together',
  life: 'map.section.life',
  account: 'map.section.account',
  help: 'map.section.help',
  legal: 'map.section.legal',
  admin: 'map.section.admin',
};

export const SITE_PAGES: SitePage[] = [
  // Study: academic day to day.
  {
    path: '/dashboard',
    labelKey: 'nav.dashboard',
    section: 'study',
    related: [
      { to: '/tasks', labelKey: 'related.dashboard.tasks' },
      { to: '/schedule', labelKey: 'related.dashboard.schedule' },
      { to: '/focus', labelKey: 'related.dashboard.focus' },
      { to: '/review', labelKey: 'related.dashboard.review' },
      { to: '/risk', labelKey: 'courseRisk.related.risk' },
    ],
  },
  {
    path: '/tasks',
    labelKey: 'nav.tasks',
    section: 'study',
    related: [
      { to: '/classes', labelKey: 'related.tasks.classes' },
      { to: '/focus', labelKey: 'related.tasks.focus' },
      { to: '/schedule', labelKey: 'related.tasks.schedule' },
      { to: '/report-card', labelKey: 'related.tasks.reportCard' },
      { to: '/task-packs', labelKey: 'related.tasks.packs' },
    ],
  },
  {
    path: '/focus',
    labelKey: 'nav.focus',
    section: 'study',
    related: [
      { to: '/tasks', labelKey: 'related.focus.tasks' },
      { to: '/review', labelKey: 'related.focus.review' },
    ],
  },
  {
    path: '/schedule',
    labelKey: 'nav.schedule',
    section: 'study',
    related: [
      { to: '/classes', labelKey: 'related.schedule.classes' },
      { to: '/notebook', labelKey: 'related.schedule.notebook' },
      { to: '/tasks', labelKey: 'related.schedule.tasks' },
    ],
  },
  {
    path: '/notebook',
    labelKey: 'nav.notebook',
    section: 'study',
    related: [
      { to: '/schedule', labelKey: 'related.notebook.schedule' },
      { to: '/classes', labelKey: 'related.notebook.classes' },
      { to: socialTabPath('friends'), labelKey: 'related.notebook.social' },
      { to: '/areas', labelKey: 'related.notebook.areas' },
    ],
  },
  {
    path: '/areas',
    labelKey: 'nav.areas',
    section: 'study',
    related: [
      { to: '/report-card', labelKey: 'related.areas.reportCard' },
      { to: '/ratings', labelKey: 'ratings.related.stats' },
      { to: '/notebook', labelKey: 'related.areas.notebook' },
      { to: '/tasks', labelKey: 'related.areas.tasks' },
    ],
  },
  {
    path: '/flashcards',
    labelKey: 'nav.flashcards',
    section: 'study',
    related: [
      { to: '/notebook', labelKey: 'related.areas.notebook' },
      { to: '/areas', labelKey: 'nav.areas' },
      { to: '/quizzes', labelKey: 'nav.quizzes' },
    ],
  },
  {
    path: '/quizzes',
    labelKey: 'nav.quizzes',
    section: 'study',
    related: [
      { to: '/flashcards', labelKey: 'nav.flashcards' },
      { to: '/notebook', labelKey: 'related.areas.notebook' },
      { to: '/areas', labelKey: 'nav.areas' },
      { to: '/social?tab=shared', labelKey: 'related.quizzes.shared' },
    ],
  },
  {
    path: '/report-card',
    labelKey: 'reportCard.title',
    section: 'study',
    parent: '/areas',
    related: [
      { to: '/classes', labelKey: 'related.reportCard.classes' },
      { to: '/tasks', labelKey: 'related.reportCard.tasks' },
      { to: '/period-review', labelKey: 'periodReview.related.review' },
    ],
  },
  {
    path: '/period-review',
    labelKey: 'periodReview.title',
    section: 'study',
    parent: '/areas',
    related: [
      { to: '/report-card', labelKey: 'periodReview.related.reportCard' },
      { to: '/focus', labelKey: 'periodReview.related.focus' },
    ],
  },
  {
    path: '/ratings',
    labelKey: 'ratings.title',
    section: 'study',
    parent: '/areas',
    related: [
      { to: '/areas', labelKey: 'ratings.related.areas' },
      { to: '/report-card', labelKey: 'ratings.related.reportCard' },
    ],
  },
  {
    path: '/risk',
    labelKey: 'courseRisk.page.title',
    section: 'study',
    parent: '/dashboard',
    related: [
      { to: '/areas', labelKey: 'courseRisk.related.areas' },
      { to: '/tasks', labelKey: 'courseRisk.related.tasks' },
    ],
  },
  {
    path: '/review',
    labelKey: 'nav.review',
    section: 'study',
    parent: '/dashboard',
    related: [
      { to: '/focus', labelKey: 'related.review.focus' },
      { to: '/wellbeing', labelKey: 'related.review.wellbeing' },
      { to: '/tasks', labelKey: 'related.review.tasks' },
    ],
  },

  // With others: class group, friends, shares.
  {
    path: '/classes',
    labelKey: 'nav.classGroups',
    section: 'together',
    related: [
      { to: '/schedule', labelKey: 'related.classGroups.schedule' },
      { to: '/notebook', labelKey: 'related.classGroups.notebook' },
      { to: socialTabPath('friends'), labelKey: 'related.classGroups.social' },
      { to: '/report-card', labelKey: 'related.classGroups.reportCard' },
    ],
  },
  {
    path: '/social',
    labelKey: 'nav.social',
    section: 'together',
    tabs: {
      requests: 'social.tab.requests',
      friends: 'social.tab.friends',
      shared: 'social.tab.shared',
      mine: 'social.tab.mine',
    },
    related: [
      { to: '/classes', labelKey: 'related.social.classes' },
      { to: '/notebook', labelKey: 'related.social.notebook' },
      { to: '/task-packs', labelKey: 'related.social.packs' },
      { to: '/quizzes', labelKey: 'related.social.quizzes' },
    ],
  },
  {
    path: '/task-packs',
    labelKey: 'nav.taskPacks',
    section: 'together',
    parent: '/tasks',
    related: [
      { to: '/classes', labelKey: 'related.packs.classes' },
      { to: '/tasks', labelKey: 'related.packs.tasks' },
    ],
  },
  {
    path: '/pad',
    labelKey: 'nav.pads',
    section: 'together',
    related: [{ to: '/notebook', labelKey: 'related.pad.notebook' }],
  },

  // Life outside classes.
  {
    path: '/wellbeing',
    labelKey: 'nav.wellbeing',
    section: 'life',
    related: [
      { to: '/review', labelKey: 'related.wellbeing.review' },
      { to: '/notes', labelKey: 'related.wellbeing.notes' },
    ],
  },
  {
    path: '/notes',
    labelKey: 'notes.title',
    section: 'life',
    related: [
      { to: '/tasks', labelKey: 'related.notes.tasks' },
      { to: '/wellbeing', labelKey: 'related.notes.wellbeing' },
    ],
  },
  {
    path: '/finance',
    labelKey: 'finance.title',
    section: 'life',
    related: [{ to: '/schedule', labelKey: 'related.finance.schedule' }],
  },

  // Account.
  {
    path: '/profile',
    labelKey: 'nav.profile',
    section: 'account',
    related: [
      { to: '/devices', labelKey: 'related.profile.devices' },
      { to: '/agent', labelKey: 'related.profile.agent' },
      { to: '/wellbeing', labelKey: 'related.profile.wellbeing' },
    ],
  },
  {
    path: '/devices',
    labelKey: 'devices.title',
    section: 'account',
    parent: '/profile',
    related: [{ to: '/profile', labelKey: 'related.devices.profile' }],
  },
  {
    path: '/agent',
    labelKey: 'nav.agent',
    section: 'account',
    related: [{ to: '/focus', labelKey: 'related.agent.focus' }],
  },
  {
    path: '/developer',
    labelKey: 'nav.developer',
    section: 'account',
    related: [
      { to: '/agent', labelKey: 'related.profile.agent' },
      { to: '/changelog', labelKey: 'related.feedback.changelog' },
    ],
  },

  // Ajuda.
  {
    path: '/changelog',
    labelKey: 'nav.changelog',
    section: 'help',
    related: [{ to: '/my-feedback', labelKey: 'related.changelog.feedback' }],
  },
  {
    path: '/my-feedback',
    labelKey: 'feedback.mine.title',
    section: 'help',
    related: [{ to: '/changelog', labelKey: 'related.feedback.changelog' }],
  },

  // Legal.
  { path: '/privacy', labelKey: 'footer.privacy', section: 'legal' },
  { path: '/terms', labelKey: 'footer.terms', section: 'legal' },
  { path: '/eula', labelKey: 'footer.eula', section: 'legal' },
  { path: '/dmca', labelKey: 'footer.dmca', section: 'legal' },

  // Admin.
  { path: '/users', labelKey: 'nav.admin.users', section: 'admin', adminOnly: true },
  { path: '/task-types', labelKey: 'nav.admin.taskTypes', section: 'admin', adminOnly: true },
  { path: '/security', labelKey: 'nav.admin.security', section: 'admin', adminOnly: true },
  { path: '/appeals', labelKey: 'nav.admin.appeals', section: 'admin', adminOnly: true },
  { path: '/feedback', labelKey: 'nav.admin.feedback', section: 'admin', adminOnly: true },
  { path: '/friend-code-requests', labelKey: 'nav.admin.friendCodes', section: 'admin', adminOnly: true },
  { path: '/pads-admin', labelKey: 'nav.admin.pads', section: 'admin', adminOnly: true },
];

const BY_PATH = new Map(SITE_PAGES.map((page) => [page.path, page]));

/** The exact page of this path (without query or anchor). */
export function sitePage(path: string): SitePage | undefined {
  return BY_PATH.get(stripQuery(path));
}

// Without ?query or #anchor (the palette opens /wellbeing#blood, for example).
function stripQuery(path: string): string {
  return path.split(/[?#]/)[0];
}

/**
 * The map page a path belongs to: the exact one, or the longest one that
 * is a prefix (/classes/abc -> /classes, /social/friends/x -> /social).
 */
export function owningPage(path: string): SitePage | undefined {
  const clean = stripQuery(path);
  const exact = BY_PATH.get(clean);
  if (exact) return exact;
  let best: SitePage | undefined;
  for (const page of SITE_PAGES) {
    if (clean.startsWith(`${page.path}/`) && (!best || page.path.length > best.path.length)) best = page;
  }
  return best;
}

export function pagesInSection(section: SiteSection, isAdmin: boolean): SitePage[] {
  return SITE_PAGES.filter((page) => page.section === section && (isAdmin || !page.adminOnly));
}

/** Chain of parent pages, from the topmost down to the page itself (e.g. Areas, Report card). */
export function pageChain(page: SitePage): SitePage[] {
  const chain: SitePage[] = [page];
  let current = page;
  while (current.parent) {
    const parent = BY_PATH.get(current.parent);
    if (!parent || chain.includes(parent)) break;
    chain.unshift(parent);
    current = parent;
  }
  return chain;
}
