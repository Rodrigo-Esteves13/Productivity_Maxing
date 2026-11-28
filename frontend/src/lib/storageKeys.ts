// Central registry of everything the app stores in the browser (F-52): avoids collisions
// and decides what is removed on sign out. New key = new entry in
// STORAGE_REGISTRY (storageKeys.test.ts fails if missing).

export const STORAGE_KEYS = {
  examMode: 'pm-exam-mode',
  singleTaskMode: 'pm-single-task-mode',
  showArchivedTasks: 'pm-show-archived-tasks',
} as const;

// device    = preference of this device (or technical state): always stays.
// userCache = data of the signed-in user that can be lost (recents, last
//             course, drafts, caches): removed on logout and when another
//             account signs in.
// userDraft = work that only exists in this browser and is unrecoverable (text the
//             server did not save, half-done quiz): stays on logout, removed when
//             another account signs in or the account is deleted.
// userKept  = only exists in this browser and would be lost forever: never deleted.
//             It is not separated by account (see the note on each entry).
// perUser   = the key already carries the account id (prefix + id): only removed when
//             that account is deleted.
export type StorageCategory = 'device' | 'userCache' | 'userDraft' | 'userKept' | 'perUser';

export interface StorageEntry {
  // Exact key, or its beginning when `prefix` is true.
  key: string;
  category: StorageCategory;
  prefix?: boolean;
  // Omitido = localStorage.
  session?: boolean;
}

const device = (key: string): StorageEntry => ({ key, category: 'device' });
const userCache = (key: string, extra?: Partial<StorageEntry>): StorageEntry => ({ key, category: 'userCache', ...extra });
const userDraft = (key: string, extra?: Partial<StorageEntry>): StorageEntry => ({ key, category: 'userDraft', ...extra });
const userKept = (key: string): StorageEntry => ({ key, category: 'userKept' });
const perUser = (key: string): StorageEntry => ({ key, category: 'perUser', prefix: true });

// Last account seen in this browser (see claimUserStorage).
export const STORAGE_OWNER_KEY = 'pmaxing:storage-owner';

// Stored per account in `<key>:<userId>` (F-52). The key without id is the old
// format: it passes to the account that used it last (see adoptUnscopedKeys).
export const ACCOUNT_SCOPED_KEYS = {
  taskTemplates: 'pm-task-templates',
  savedFilterViews: 'dashboard-saved-filter-views',
  scheduleImportOptions: 'pmaxing.scheduleImportOptions',
  bestStreak: 'pmaxing.bestStreak',
  gradeTargets: 'pm-grade-targets',
  areaOrder: 'pm-area-order',
  // Quiz: half-done attempt, wrong ones already sent to flashcards, last
  // wrong answers, last exam, "do not ask" and focus session.
  quizSession: 'pm-quiz-session',
  quizCardsSent: 'pm-quiz-cards-sent',
  quizLastWrong: 'pm-quiz-last-wrong',
  quizLastExam: 'pm-quiz-last-exam',
  quizFocusOptOut: 'pm-quiz-focus-optout',
  quizFocusSession: 'pm-quiz-focus-session',
} as const;

export const STORAGE_REGISTRY: readonly StorageEntry[] = [
  // Appearance, accessibility, language and notices.
  device('pmaxing-language'),
  device('accent-color'),
  device('accessibility-prefs'),
  device('pm_cookie_notice_dismissed'),
  device('pm-install-dismissed'),
  device('palette-shortcuts-enabled'),
  // How each page is displayed and how Focus behaves (no content).
  device('dashboard-table-density'),
  device('dashboard-widget-order'),
  device('dashboard-widget-prefs'),
  device('pm-schedule-view'),
  device('pm-tasks-view'),
  device('pm-tasks-sort-mode'),
  device('pm-tasks-sort-direction'),
  device('pm-tasks-table-column-order'),
  device('pm-area-list-prefs'),
  device('pm-notebook-autosave'),
  device('pm-focus-ambient'),
  device('pm-focus-keep-screen-on'),
  device('pm-daily-digest-enabled'),
  device('attendance-absence-limit-pct'),
  device('ects-hours-per-credit'),
  device('no-leisure-days-goal'),
  device('streak-rest-mode'),
  device('pmaxing:test-gaps-mode'),
  device('pmaxing.sharePanelOpen'),
  device(STORAGE_KEYS.examMode),
  device(STORAGE_KEYS.singleTaskMode),
  device(STORAGE_KEYS.showArchivedTasks),
  device('pm-plan-mode'),
  // Privacy mode: deleting it would show the values on screen again.
  device('pmaxing.finance.privacy'),
  // Technical state: open tabs, post-OAuth destination (expires by itself and
  // is read right after login) and the owner of this storage.
  device('pmaxing:live-tabs'),
  device('post-auth-redirect'),
  device(STORAGE_OWNER_KEY),

  // Recentes e ultima escolha.
  userCache('palette-recents'),
  userCache('palette-recents:', { prefix: true }),
  userCache('pmaxing-pad-recents'),
  userCache('pmaxing-quick-add-last-area'),
  userCache('pmaxing-notebook-area'),
  // Rascunhos e trabalho a meio.
  userDraft('pmaxing:notebook-unsaved:', { prefix: true, session: true }),
  userCache('pmaxing:pending-notebook-entry', { session: true }),
  userCache('pmaxing:focus-plan:', { prefix: true }),
  userCache('pmaxing:focus-break'),
  // "Already seen" marks, which can be recomputed. Achievements seed the
  // base again without announcing the old ones.
  userCache('pmaxing:last-activity'),
  userCache('pmaxing:onboarding-dismissed'),
  userCache('pmaxing.earnedBadges'),
  userCache('class-announcements-seen'),
  // Name used before the rename (see lib/classGroupSeen).
  userCache('turma-announcements-seen'),
  userCache('pm-daily-digest-', { prefix: true }),
  // Old check-in key, from before it was per account.
  userCache('pmaxing:lastOverdueCheckDate'),

  // Old format of the per-account keys: only exists until the first account signs in.
  ...Object.values(ACCOUNT_SCOPED_KEYS).map(userKept),

  perUser('greeting-prefs:'),
  perUser('pmaxing:lastOverdueCheckDate:'),
  perUser('pm-push-prompt-answered:'),
  // Written by hand or not stored by the server (templates, filter views,
  // schedule import options, best streak, grade targets, Areas order
  // and the local state of quizzes).
  ...Object.values(ACCOUNT_SCOPED_KEYS).map((key) => perUser(`${key}:`)),
];

// Entry that governs a key: the exact one beats a prefix, and between prefixes
// the longest wins ('pm-daily-digest-enabled' is not a digest day).
export function findStorageEntry(key: string, session = false): StorageEntry | undefined {
  let best: StorageEntry | undefined;
  for (const entry of STORAGE_REGISTRY) {
    if (Boolean(entry.session) !== session) continue;
    if (!entry.prefix) {
      if (entry.key === key) return entry;
    } else if (key.startsWith(entry.key) && (!best || entry.key.length > best.key.length)) {
      best = entry;
    }
  }
  return best;
}

// Best-effort: without storage (private mode) there is nothing to clear.
function removeWhere(session: boolean, shouldRemove: (key: string) => boolean): void {
  try {
    const storage = session ? sessionStorage : localStorage;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key !== null) keys.push(key);
    }
    for (const key of keys) if (shouldRemove(key)) storage.removeItem(key);
  } catch {
    // Armazenamento bloqueado.
  }
}

function removeCategories(categories: readonly StorageCategory[]): void {
  for (const session of [false, true]) {
    removeWhere(session, (key) => {
      const category = findStorageEntry(key, session)?.category;
      return category !== undefined && categories.includes(category);
    });
  }
}

// Logout: removes what belongs to the signed-in user and can be lost.
export function clearUserStorage(): void {
  removeCategories(['userCache']);
}

// The account changes or disappears: its half-done work too.
function clearPreviousAccountStorage(): void {
  removeCategories(['userCache', 'userDraft']);
}

// Account deleted: also the keys with its id. The userKept ones stay, because they are
// not separated by account and may belong to someone else in this browser.
export function removeAccountStorage(userId: string): void {
  clearPreviousAccountStorage();
  removeWhere(false, (key) => {
    const entry = findStorageEntry(key);
    return entry?.category === 'perUser' && key === `${entry.key}${userId}`;
  });
}

// Key of the account signed in on this browser. Without a known owner (or without
// storage) the key without id is used, which the first account adopts.
export function accountStorageKey(base: string): string {
  try {
    const owner = localStorage.getItem(STORAGE_OWNER_KEY);
    return owner === null ? base : `${base}:${owner}`;
  } catch {
    return base;
  }
}

// Moves the data without id to the given account. Never deletes what it could not
// copy, nor overwrites what the account already has.
function adoptUnscopedKeys(userId: string): void {
  for (const base of Object.values(ACCOUNT_SCOPED_KEYS)) {
    try {
      const value = localStorage.getItem(base);
      const target = `${base}:${userId}`;
      if (value === null || localStorage.getItem(target) !== null) continue;
      localStorage.setItem(target, value);
      localStorage.removeItem(base);
    } catch {
      // Storage full or blocked: the old data stays where it is.
    }
  }
}

// An account signed in. If it differs from the previous one (session that expired without
// logout, for example) clears what was left; the same account keeps its drafts.
export function claimUserStorage(userId: string): void {
  try {
    const owner = localStorage.getItem(STORAGE_OWNER_KEY);
    // Before changing owner: the old data belongs to whoever used the browser.
    adoptUnscopedKeys(owner ?? userId);
    if (owner === userId) return;
    if (owner !== null) clearPreviousAccountStorage();
    localStorage.setItem(STORAGE_OWNER_KEY, userId);
  } catch {
    // Armazenamento bloqueado.
  }
}
