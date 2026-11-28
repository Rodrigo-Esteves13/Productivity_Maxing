export const MAX_PACK_ITEMS = 50;
export const MAX_PACK_NAME_LENGTH = 80;
// Same as the title limit of a task (CreateTaskDto).
export const MAX_PACK_ITEM_TITLE_LENGTH = 200;
export const MAX_PACKS_PER_USER = 20;
// Pending update requests returned at once (each task has at
// most one, so this is "up to N imported tasks with changes").
export const PACK_UPDATES_PAGE_SIZE = 100;

// Per-minute request limits (per route).
export const PACK_WRITES_PER_MINUTE = 10;
export const PACK_ITEM_WRITES_PER_MINUTE = 30;
export const PACK_UPDATE_DECISIONS_PER_MINUTE = 30;
export const PACK_CODE_PREVIEW_PER_MINUTE = 30;
export const PACK_CODE_IMPORT_PER_MINUTE = 10;
export const PACK_PUBLISH_PER_MINUTE = 10;
