import type { ReactNode } from 'react';
import ActionButton from '../UI/ActionButton';
import { RefreshIcon } from '../UI/Icons';

interface FinanceSubmitButtonProps {
  isSubmitting: boolean;
  /** Also disables without a request in progress (e.g. nothing changed). */
  disabled?: boolean;
  children: ReactNode;
}

// Submit button that stays disabled with a spinner while the request runs.
export default function FinanceSubmitButton({ isSubmitting, disabled = false, children }: FinanceSubmitButtonProps) {
  return (
    <ActionButton type="submit" disabled={isSubmitting || disabled} aria-busy={isSubmitting} className="inline-flex items-center gap-2">
      {isSubmitting && <RefreshIcon className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
      {children}
    </ActionButton>
  );
}
