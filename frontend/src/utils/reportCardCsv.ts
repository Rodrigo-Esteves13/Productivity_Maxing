import { escapeCsvField } from './taskExportFormats';
import type { PeriodReportCard } from '../types/models';

type Translate = (key: string) => string;

// Raw values (decimal point): a CSV with decimal comma broke the columns.
function cell(value: number | null): string {
  return value === null ? '' : String(value);
}

// Report card of a period in CSV: translated header, one line per course and
// a final line with the average and credits of the period.
export function reportCardToCsv(card: PeriodReportCard, t: Translate): string {
  const header = [
    t('reportCard.course'),
    t('reportCard.credits'),
    t('reportCard.grade'),
    t('reportCard.result'),
  ];
  const lines = [header.map(escapeCsvField).join(',')];
  for (const row of card.areas) {
    lines.push(
      [
        row.areaName,
        cell(row.credits),
        cell(row.average),
        t(row.passed ? 'reportCard.passed' : 'reportCard.notPassed'),
      ]
        .map(escapeCsvField)
        .join(','),
    );
  }
  lines.push(
    [t('reportCard.average'), String(card.earnedCredits), cell(card.average), ''].map(escapeCsvField).join(','),
  );
  return lines.join('\n') + '\n';
}

export function reportCardFileName(card: Pick<PeriodReportCard, 'periodName'>): string {
  const slug = card.periodName
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return `pmaxing_report_card_${slug || 'period'}.csv`;
}
