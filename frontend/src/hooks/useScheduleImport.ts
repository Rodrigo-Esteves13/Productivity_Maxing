import { useState } from 'react';
import { importSchedule } from '../api/scheduleService';
import {
  parseIcsSchedule,
  DEFAULT_ICS_IMPORT_OPTIONS,
  type IcsImportOptions,
} from '../utils/parseIcsSchedule';
import type { ImportScheduleResult } from '../types/models';
import { translateNow } from '../i18n/translate';
import { usePersistedState, type PersistedCodec } from './usePersistedState';
import { ACCOUNT_SCOPED_KEYS, accountStorageKey } from '../lib/storageKeys';

export type ScheduleImportStage = 'idle' | 'reading' | 'importing' | 'done' | 'error';

export interface ScheduleImportOutcome {
  parseErrors: string[];
  backendResult: ImportScheduleResult | null;
}

// Same orchestration as useTaskImport.ts, adapted to .ics: read the file ->
// parseIcsSchedule (client-side, see utils/parseIcsSchedule.ts) ->
// POST /schedule/import -> gather parsing and backend errors in a single place
// for the modal to render.
function parseOptions(raw: string | null): IcsImportOptions {
  try {
    if (!raw) return DEFAULT_ICS_IMPORT_OPTIONS;
    const parsed = JSON.parse(raw) as Partial<IcsImportOptions>;
    const list = (v: unknown, fallback: string[]) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 30) : fallback;
    const seg = parsed.subjectSegment;
    return {
      subjectSegment:
        seg === 'whole' || seg === 'auto' || (typeof seg === 'number' && seg >= 1 && seg <= 10)
          ? seg
          : 'auto',
      subjectSeparator:
        typeof parsed.subjectSeparator === 'string' ? parsed.subjectSeparator.slice(0, 5) : '|',
      professorKeywords: list(parsed.professorKeywords, DEFAULT_ICS_IMPORT_OPTIONS.professorKeywords),
      includeKeywords: list(parsed.includeKeywords, []),
      excludeKeywords: list(parsed.excludeKeywords, []),
    };
  } catch {
    return DEFAULT_ICS_IMPORT_OPTIONS;
  }
}

// Saved per account. Without storage (private mode) they only last this session.
const OPTIONS_CODEC: PersistedCodec<IcsImportOptions> = {
  parse: parseOptions,
  serialize: (options) => JSON.stringify(options),
};

export function useScheduleImport() {
  const [options, setOptions] = usePersistedState(
    accountStorageKey(ACCOUNT_SCOPED_KEYS.scheduleImportOptions),
    OPTIONS_CODEC,
  );
  const [stage, setStage] = useState<ScheduleImportStage>('idle');
  const [outcome, setOutcome] = useState<ScheduleImportOutcome | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const reset = () => {
    setStage('idle');
    setOutcome(null);
    setErrorMessage(null);
  };

  const runImport = async (file: File) => {
    setStage('reading');
    setErrorMessage(null);
    setOutcome(null);

    try {
      const text = await file.text();
      const { rows, errors: parseErrors } = parseIcsSchedule(text, options);

      if (rows.length === 0) {
        setOutcome({ parseErrors, backendResult: null });
        setStage('error');
        return;
      }

      setStage('importing');
      const backendResult = await importSchedule(rows);
      setOutcome({ parseErrors, backendResult });
      setStage('done');
    } catch (err) {
      console.error('Schedule import failed:', err);
      setErrorMessage(translateNow('hook.icsImportFailed'));
      setStage('error');
    }
  };

  return { stage, outcome, errorMessage, runImport, reset, options, setOptions };
}
