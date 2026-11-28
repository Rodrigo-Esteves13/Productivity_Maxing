// Idempotency keys of creation requests (Idempotency-Key).
// One key per creation attempt: the retry of the same attempt reuses it
// (the backend returns the already created row) and only a successful creation generates another.

/** Result of a creation request: success, failure (retry) or key already used (409). */
export const KEY_CONFLICT = 'KEY_CONFLICT' as const;
export type SubmitOutcome = boolean | typeof KEY_CONFLICT;

export function newRequestId(): string {
  return crypto.randomUUID();
}

export class IdempotentAttempt {
  private key: string | null = null;
  private busy = false;

  private readonly makeId: () => string;

  constructor(makeId: () => string = newRequestId) {
    this.makeId = makeId;
  }

  get inFlight(): boolean {
    return this.busy;
  }

  private currentKey(): string {
    this.key ??= this.makeId();
    return this.key;
  }

  /**
   * Runs the creation with the attempt key. A second click while the
   * first is running returns false without a request. On 409 generates a new key and repeats once.
   */
  async run(action: (key: string) => Promise<SubmitOutcome>): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    try {
      let outcome = await action(this.currentKey());
      if (outcome === KEY_CONFLICT) {
        this.key = null;
        outcome = await action(this.currentKey());
      }
      if (outcome === true || outcome === KEY_CONFLICT) this.key = null;
      return outcome === true;
    } finally {
      this.busy = false;
    }
  }
}
