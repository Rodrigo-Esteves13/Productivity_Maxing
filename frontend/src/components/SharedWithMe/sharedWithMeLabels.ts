import type { SharedWithMeRole } from '../../api/notebookShareService';

export const ROLE_KEY: Record<SharedWithMeRole, string> = {
  VIEWER: 'sharedWithMe.role.viewer',
  EDITOR: 'sharedWithMe.role.editor',
  CO_OWNER: 'sharedWithMe.role.coOwner',
};

// Color comes from the server (Area colorHex): only #rgb/#rrggbb accepted, never
// free text inside a style.
export const isHexColor = (value: string | null): value is string =>
  value !== null && /^#[0-9a-fA-F]{3,8}$/.test(value);

export const FALLBACK_AREA_COLOR = '#808080';

export const areaColorOf = (value: string | null): string =>
  isHexColor(value) ? value : FALLBACK_AREA_COLOR;
