import { useCallback } from 'react';
import { useI18n } from '../i18n/useI18n';
import { formatEnumLabel } from '../utils/formatEnumLabel';

// Translated label of an enum value stored in the DB (VERY_EASY, ON_TRACK...).
// Key `enum.<VALOR>`; if there is no translation yet, falls back to the old
// format ("Very Easy"), so a new enum never shows a raw key.
export function useEnumLabel(): (value: string | null | undefined) => string {
  const { t } = useI18n();
  return useCallback(
    (value) => {
      if (!value) return t('common.na');
      const key = `enum.${value}`;
      const label = t(key);
      return label === key ? formatEnumLabel(value) : label;
    },
    [t],
  );
}
