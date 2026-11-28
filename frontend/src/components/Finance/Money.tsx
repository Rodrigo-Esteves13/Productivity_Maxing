import { useEffect, useState } from 'react';
import { formatMoney } from '../../lib/money';
import { PRIVACY_MASK, PRIVACY_REVEAL_MS } from '../../lib/privacy';
import { usePrivacyMode } from '../../hooks/usePrivacyMode';
import { useI18n } from '../../i18n/useI18n';

type MoneyFormatter = (cents: number, currency: string) => string;

interface PrivateTextProps {
  /**
   * Builds the text; `money` returns the real value or the mask. `masked` tells
   * whether privacy mode is hiding (for text that is not money, such as
   * the name of a subscription).
   */
  render: (money: MoneyFormatter, masked: boolean) => string;
  className?: string;
}

// Single point where a money value becomes text on screen. With privacy
// mode on it shows the mask; clicking or tapping reveals THIS value
// for PRIVACY_REVEAL_MS.
export function PrivateText({ render, className = '' }: PrivateTextProps) {
  const { t, lang } = useI18n();
  const { enabled } = usePrivacyMode();
  const [revealed, setRevealed] = useState(false);
  const hidden = enabled && !revealed;

  useEffect(() => {
    if (!revealed) return;
    const timer = setTimeout(() => setRevealed(false), PRIVACY_REVEAL_MS);
    return () => clearTimeout(timer);
  }, [revealed]);

  useEffect(() => {
    if (!enabled) setRevealed(false);
  }, [enabled]);

  if (!hidden) return <span className={className}>{render((cents, currency) => formatMoney(cents, currency, lang), false)}</span>;
  return (
    <button
      type="button"
      onClick={() => setRevealed(true)}
      aria-label={t('finance.privacy.reveal')}
      title={t('finance.privacy.reveal')}
      className={`cursor-pointer rounded-sm bg-transparent p-0 text-inherit focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-400 ${className}`}
    >
      {render(() => PRIVACY_MASK, true)}
    </button>
  );
}

interface MoneyProps {
  cents: number;
  currency: string;
  /** Text before the value, for example "+" (hidden together with it). */
  prefix?: string;
  className?: string;
}

export default function Money({ cents, currency, prefix = '', className }: MoneyProps) {
  return <PrivateText className={className} render={(money) => `${prefix}${money(cents, currency)}`} />;
}
