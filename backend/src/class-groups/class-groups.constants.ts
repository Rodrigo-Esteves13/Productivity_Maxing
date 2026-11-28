// ClassGroup limits. A single place for DTOs, services and controllers.
export const CLASS_GROUP_NAME_MAX_LENGTH = 80;
export const CLASS_GROUP_DESCRIPTION_MAX_LENGTH = 500;
export const MAX_CLASS_GROUPS_PER_USER = 20;
export const MAX_MEMBERS_PER_CLASS_GROUP = 200;
export const MAX_NOTES_PER_CLASS_GROUP = 500;
export const MAX_FILES_PER_CLASS_GROUP = 300;
export const MAX_LINKED_AREAS_PER_MEMBER = 20;
export const MAX_PACKS_PER_CLASS_GROUP = 50;

export const CLASS_GROUP_NOTE_TITLE_MAX_LENGTH = 200;
export const CLASS_GROUP_NOTE_MAX_CONTENT_LENGTH = 50_000;
export const ANNOUNCEMENT_TITLE_MAX_LENGTH = 200;
export const ANNOUNCEMENT_BODY_MAX_LENGTH = 5_000;
export const ANNOUNCEMENTS_PAGE_SIZE = 50;
export const LINKED_ENTRIES_PAGE_SIZE = 200;
export const SEARCH_RESULTS_LIMIT = 20;
export const SEARCH_QUERY_MAX_LENGTH = 200;

// Invite code: without 0/O/1/I/L so it can be read aloud in a class.
export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 8;
export const INVITE_CODE_PATTERN = /^[A-Z0-9]{8}$/;

// Joining with a code is the only endpoint open to guessing: low limit.
export const JOIN_PER_MINUTE = 10;
export const CLASS_GROUP_WRITES_PER_MINUTE = 60;
export const CLASS_GROUP_NOTE_SAVES_PER_MINUTE = 120;
export const CLASS_GROUP_UPLOADS_PER_MINUTE = 20;

export const classGroupPath = (classGroupId: string) =>
  `/classes/${classGroupId}`;
export const CLASS_GROUPS_PATH = '/classes';
// Pending direct invites per person (prevents invite spam).
export const MAX_PENDING_INVITES_PER_USER = 50;
