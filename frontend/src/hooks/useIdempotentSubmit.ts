import { useCallback, useRef, useState } from 'react';
import { IdempotentAttempt, type SubmitOutcome } from '../lib/idempotency';

// Submit of a creation form: synchronous lock (a fast double click does not
// fire two requests) and one Idempotency-Key per attempt. `isSubmitting`
// serves to disable the button and show the spinner.
export function useIdempotentSubmit() {
  const attemptRef = useRef<IdempotentAttempt | null>(null);
  attemptRef.current ??= new IdempotentAttempt();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submit = useCallback(async (action: (key: string) => Promise<SubmitOutcome>): Promise<boolean> => {
    const attempt = attemptRef.current as IdempotentAttempt;
    if (attempt.inFlight) return false;
    setIsSubmitting(true);
    try {
      return await attempt.run(action);
    } finally {
      setIsSubmitting(false);
    }
  }, []);

  return { submit, isSubmitting };
}
