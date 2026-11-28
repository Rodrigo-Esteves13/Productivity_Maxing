import { useCallback, useContext } from 'react';
import { PrivacyModeContext, type PrivacyModeValue } from '../context/privacy-mode-context';
import { formatMoney } from '../lib/money';
import { PRIVACY_MASK } from '../lib/privacy';
import { useI18n } from '../i18n/useI18n';

export function usePrivacyMode(): PrivacyModeValue {
  return useContext(PrivacyModeContext);
}

/**
 * Formats money as text. With privacy mode on it always returns the mask
 * (use for aria-labels, chart axes and tooltips, titles).
 * For on-screen values that can be revealed with a tap, use <Money>.
 */
export function useMoneyText(): (cents: number, currency: string) => string {
  const { enabled } = usePrivacyMode();
  const { lang } = useI18n();
  return useCallback((cents, currency) => (enabled ? PRIVACY_MASK : formatMoney(cents, currency, lang)), [enabled, lang]);
}

// Class for money inputs that come prefilled (editing): the dots only
// disappear while the field is focused.
const MASKED_INPUT_CLASS = '[-webkit-text-security:disc] focus:[-webkit-text-security:none]';

export function usePrivateInputClass(): string {
  return usePrivacyMode().enabled ? MASKED_INPUT_CLASS : '';
}
