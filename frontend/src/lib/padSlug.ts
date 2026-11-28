// Same rules as the backend PAD_SLUG_PATTERN (pads.constants.ts):
// lowercase letters, digits, - and _, up to 100 characters, starting with a letter/digit.
export const PAD_SLUG_MAX_LENGTH = 100;
export const PAD_MAX_CONTENT_LENGTH = 100_000;
const PAD_SLUG_PATTERN = /^[a-z0-9][a-z0-9_-]{0,99}$/;

/** "Física 1A" becomes "fisica-1a". Empty when nothing valid is left. */
export function toPadSlug(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/^[-_]+/, '')
    .slice(0, PAD_SLUG_MAX_LENGTH);
}

export function isValidPadSlug(slug: string): boolean {
  return PAD_SLUG_PATTERN.test(slug);
}
