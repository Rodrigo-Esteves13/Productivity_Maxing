import { BadRequestException } from '@nestjs/common';
import { fileTypeFromBuffer } from 'file-type';
import { toUtf8TextBuffer } from './attachment-text.util';

// Validation of a file uploaded as an attachment, shared by the Notebook and
// the ClassGroup files: same private bucket, same accepted types.

// Formats with real magic bytes, detected from the file content,
// never from the extension the client claims (same criterion as
// photos). DOCX/PPTX/XLSX are in practice ZIP files with their own internal
// structure; `file-type` already knows how to tell that apart from a generic ZIP.
const ATTACHMENT_BINARY_MIME_TO_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/zip': 'zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'pptx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
};

// Plain text formats have no magic bytes at all to detect (it is
// just text), so validation here is different: no binary bytes +
// requested extension in this list + size limit (see
// ATTACHMENT_MAX_SIZE_BYTES). They are never executed anywhere on the
// server, only stored and returned as a download.
const ATTACHMENT_TEXT_EXTENSIONS = new Set(['py', 'txt', 'md', 'json', 'csv']);

// Reexport: the constant now lives in common/upload-limits.ts.
export { ATTACHMENT_MAX_SIZE_BYTES } from '../common/upload-limits';

export const ATTACHMENT_NAME_MAX_LENGTH = 200;

// Only for the name shown/downloaded later: strips slashes and
// control characters/quotes (avoids confusing the Content-Disposition
// header of the download). The real path in the bucket never uses
// this value, it is always a UUID generated on the server (see `path` in
// addAttachment), so this is not a defense against path traversal,
// it is only hygiene of the displayed name.
function sanitizeFileName(name: string): string {
  return (
    name
      .replace(/[\\/]/g, '_')
      // eslint-disable-next-line no-control-regex -- removing control characters is the very goal of this regex, not an accidental catch.
      .replace(/[\x00-\x1F\x7F"]/g, '')
      .trim()
  );
}

// Same as what createSignedUrl(path, ttl, { download: name }) returns: the
// `download` is not part of the signature, storage-js just appends it to the end
// of the URL (encodeURI of "&download=<name>"). createSignedUrls only accepts one
// name for the whole batch, so each attachment gets its own here.
export function withDownloadName(signedUrl: string, fileName: string): string {
  if (!fileName) return signedUrl;
  const query = new URLSearchParams({ download: fileName }).toString();
  return `${signedUrl}${encodeURI(`&${query}`)}`;
}

/**
 * New visible name of an attachment: same hygiene as upload and the real extension
 * always at the end (the download uses this name). Empty after cleaning = null.
 */
export function renamedFileName(name: string, ext: string): string | null {
  const suffix = `.${ext}`;
  const clean = sanitizeFileName(name);
  const base = clean.toLowerCase().endsWith(suffix)
    ? clean.slice(0, -suffix.length)
    : clean;
  const trimmed = base
    .slice(0, ATTACHMENT_NAME_MAX_LENGTH - suffix.length)
    .trim();
  return trimmed ? `${trimmed}${suffix}` : null;
}

export interface ValidatedAttachment {
  originalFileName: string;
  ext: string;
  content: Buffer;
  contentType: string;
}

export async function validateAttachmentUpload(
  file: Express.Multer.File,
): Promise<ValidatedAttachment> {
  // Name exactly as the client sent it, only to show/download later,
  // never used for the storage path (that is always a UUID, see
  // `path` below). Cut at 200 chars so there is never a
  // Content-Disposition with an out of control name.
  const originalFileName =
    sanitizeFileName(file.originalname || 'file').slice(
      0,
      ATTACHMENT_NAME_MAX_LENGTH,
    ) || 'file';
  const claimedExt = originalFileName.includes('.')
    ? originalFileName.split('.').pop()!.toLowerCase()
    : '';

  // Never trust the extension or mimetype declared by the client:
  // for formats with real magic bytes (PDF/DOCX/PPTX/XLSX/ZIP), the
  // detected type rules, even if the requested extension says something
  // else. For plain text (no magic bytes), accept only if the requested
  // extension is in the allowed list AND the content does not look binary.
  // A detected type outside the binary list (e.g. "<?xml" at the top of a .md
  // yields application/xml, UTF-16 yields audio) does not rule: it falls through to
  // text validation, which is what those files are.
  const detected = await fileTypeFromBuffer(file.buffer);
  const binaryExt = detected
    ? ATTACHMENT_BINARY_MIME_TO_EXT[detected.mime]
    : undefined;
  let ext: string | undefined = binaryExt;
  let content = file.buffer;
  if (!binaryExt && ATTACHMENT_TEXT_EXTENSIONS.has(claimedExt)) {
    const text = toUtf8TextBuffer(file.buffer);
    if (text) {
      ext = claimedExt;
      content = text;
    }
  }

  if (!ext) {
    throw new BadRequestException(
      'Unsupported file type. Allowed: PDF, DOCX, PPTX, XLSX, ZIP, PY, TXT, MD, JSON, CSV.',
    );
  }

  return {
    originalFileName,
    ext,
    content,
    // Text always goes as text/plain: it is in the bucket MIME list
    // (application/octet-stream is not) and the browser never interprets it
    // as HTML, whatever the content.
    contentType: binaryExt && detected ? detected.mime : 'text/plain',
  };
}
