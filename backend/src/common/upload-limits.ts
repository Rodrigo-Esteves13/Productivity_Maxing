import { FileInterceptor } from '@nestjs/platform-express';
import type { Options as MulterOptions } from 'multer';

// Maximum upload sizes (bytes), a single place for the controllers.
const BYTES_PER_MB = 1024 * 1024;

export const AVATAR_MAX_SIZE_BYTES = 5 * BYTES_PER_MB;
export const NOTEBOOK_PHOTO_MAX_SIZE_BYTES = 8 * BYTES_PER_MB;
// Attachments (notebook, tasks, class groups): documents weigh more than a photo.
export const ATTACHMENT_MAX_SIZE_BYTES = 20 * BYTES_PER_MB;

// File uploads per minute and per IP, on top of the global limit.
export const UPLOADS_PER_MINUTE = 10;
export const AVATAR_UPLOADS_PER_MINUTE = UPLOADS_PER_MINUTE;

// Mitigation for GHSA-72gw-mp4g-v24j: fieldNestingDepth is not yet in the
// Options.limits type of the installed @types/multer.
export type MulterLimitsWithFieldNestingDepth = NonNullable<
  MulterOptions['limits']
> & {
  fieldNestingDepth?: number;
};

const SINGLE_FILE_COUNT = 1;
const NO_EXTRA_FIELDS = 0;
const FIELD_NESTING_DEPTH = 1;

// Single file upload interceptor: maximum size, 1 file,
// 0 extra fields and limited nesting depth.
export function singleFileUpload(field: string, maxBytes: number) {
  return FileInterceptor(field, {
    limits: {
      fileSize: maxBytes,
      files: SINGLE_FILE_COUNT,
      fields: NO_EXTRA_FIELDS,
      fieldNestingDepth: FIELD_NESTING_DEPTH,
    } as MulterLimitsWithFieldNestingDepth,
  });
}
