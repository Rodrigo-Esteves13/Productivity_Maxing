// Same limits as the backend (class-groups.constants.ts). Here only to give early
// feedback in the forms; the backend does the real validation.
export const CLASS_GROUP_NAME_MAX_LENGTH = 80;
export const CLASS_GROUP_DESCRIPTION_MAX_LENGTH = 500;
export const CLASS_GROUP_NOTE_TITLE_MAX_LENGTH = 200;
export const CLASS_GROUP_NOTE_MAX_CONTENT_LENGTH = 50_000;
export const ANNOUNCEMENT_TITLE_MAX_LENGTH = 200;
export const ANNOUNCEMENT_BODY_MAX_LENGTH = 5_000;
export const INVITE_CODE_LENGTH = 8;

export type ClassGroupTab = 'announcements' | 'deadlines' | 'programs' | 'schedule' | 'packs' | 'notes' | 'files' | 'subjects' | 'members';

export const CLASS_GROUP_TABS: ClassGroupTab[] = ['announcements', 'deadlines', 'programs', 'schedule', 'packs', 'notes', 'files', 'subjects', 'members'];

export const CLASS_GROUP_TAB_LABEL_KEY: Record<ClassGroupTab, string> = {
  announcements: 'classGroup.tab.announcements',
  schedule: 'classGroup.tab.schedule',
  programs: 'classGroup.tab.programs',
  deadlines: 'classGroup.tab.deadlines',
  packs: 'classGroup.tab.packs',
  notes: 'classGroup.tab.notes',
  files: 'classGroup.tab.files',
  subjects: 'classGroup.tab.subjects',
  members: 'classGroup.tab.members',
};

export function isClassGroupTab(value: string | null): value is ClassGroupTab {
  return value !== null && (CLASS_GROUP_TABS as string[]).includes(value);
}

/** Invite link: opens /classes with the code already filled in. */
export function classGroupInviteLink(code: string): string {
  return `${window.location.origin}/classes?code=${encodeURIComponent(code)}`;
}
