import { escapeCsvField } from '../utils/taskExportFormats';

// Template CSV for task import. The headers are the English names
// that utils/parseTaskImportFile.ts accepts (independent of the app language).
export const TASK_IMPORT_TEMPLATE_FILENAME = 'tasks-import-template.csv';
export const TASK_IMPORT_TEMPLATE_MIME = 'text/csv;charset=utf-8';
// Excel only reads UTF-8 (accents) when the file starts with a BOM.
const UTF8_BOM = '﻿';
const CSV_LINE_BREAK = '\r\n';

export const TASK_IMPORT_TEMPLATE_HEADERS = [
  'Title',
  'Date',
  'Area',
  'Period',
  'Type',
  'Weight',
  'Difficulty',
  'Status',
  'Topics',
] as const;
const TASK_IMPORT_TEMPLATE_EXAMPLE = [
  'Chapter 3 exercises',
  '2026-09-30',
  'Calculus',
  '',
  '',
  '',
  'MEDIUM',
  'NOT_STARTED',
  'Limits',
];

export function buildTaskImportTemplateCsv(): string {
  const lines = [TASK_IMPORT_TEMPLATE_HEADERS, TASK_IMPORT_TEMPLATE_EXAMPLE].map((cells) =>
    cells.map(escapeCsvField).join(','),
  );
  return UTF8_BOM + lines.join(CSV_LINE_BREAK) + CSV_LINE_BREAK;
}
