// Which attachments have an in-app preview, by extension validated in the backend
// (NotebookAttachment.extension). DOCX/PPTX/XLSX/ZIP have none: download only.
export type AttachmentPreviewKind = 'pdf' | 'text';

// What the preview needs from a file: Notebook attachments and ClassGroup
// files both have this shape.
export interface PreviewableFile {
  id: string;
  originalFileName: string;
  extension: string;
  url: string | null;
}

const PREVIEW_KIND_BY_EXTENSION: Record<string, AttachmentPreviewKind> = {
  pdf: 'pdf',
  md: 'text',
  txt: 'text',
  py: 'text',
  json: 'text',
  csv: 'text',
};

// The PDF is shown in an iframe from a blob: with this fixed type, never
// with the type Storage returned.
export const PDF_MIME_TYPE = 'application/pdf';

// A 20 MB .txt in a <pre> freezes the page; the rest is left to download.
export const TEXT_PREVIEW_MAX_CHARS = 200_000;

export function getPreviewKind(extension: string): AttachmentPreviewKind | null {
  return PREVIEW_KIND_BY_EXTENSION[extension.toLowerCase()] ?? null;
}
