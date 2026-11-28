import { Logger } from '@nestjs/common';

// Small circuit breaker for external HTTP clients called often
// (Distance Matrix, quotes, web push). Closed: requests pass. After
// `failureThreshold` consecutive failures it opens: for `openDurationMs` all
// requests fail immediately with CircuitOpenError, without touching the network.
// After that time it is half-open: lets ONE test request through; success
// closes it, failure opens it again. One instance per client.

export type CircuitState = 'closed' | 'open' | 'half-open';

export interface CircuitBreakerLogger {
  warn(message: string): void;
  log(message: string): void;
}

export interface CircuitBreakerOptions {
  /** Short client name, only for logs and for the error. */
  name: string;
  failureThreshold: number;
  openDurationMs: number;
  /** Injectable clock (tests). Defaults to Date.now. */
  now?: () => number;
  logger?: CircuitBreakerLogger;
  /**
   * Which errors count as a provider failure. The others (e.g. address with no
   * route, unknown symbol) pass to the caller without opening the circuit.
   */
  isFailure?: (error: unknown) => boolean;
}

export interface ExecuteOptions<T> {
  /** Response that arrived but counts as a failure (e.g. quota exhausted). */
  isFailureResult?: (result: T) => boolean;
}

/** Thrown without making the request while the circuit is open. */
export class CircuitOpenError extends Error {
  constructor(readonly client: string) {
    super(`${client} circuit is open`);
    this.name = 'CircuitOpenError';
  }
}

export class CircuitBreaker {
  private currentState: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private openedAt = 0;
  // Goes up on each opening. A request that started before the last opening
  // (old epoch) no longer says anything about the provider now: its result
  // is ignored, otherwise a late success would close the circuit without waiting
  // openDurationMs or going through the test request.
  private openEpoch = 0;
  private probeInFlight = false;
  private readonly now: () => number;
  private readonly logger: CircuitBreakerLogger;
  private readonly isFailure: (error: unknown) => boolean;

  constructor(private readonly options: CircuitBreakerOptions) {
    this.now = options.now ?? (() => Date.now());
    this.logger = options.logger ?? new Logger(CircuitBreaker.name);
    this.isFailure = options.isFailure ?? (() => true);
  }

  get state(): CircuitState {
    if (
      this.currentState === 'open' &&
      this.now() - this.openedAt >= this.options.openDurationMs
    ) {
      this.transition('half-open');
    }
    return this.currentState;
  }

  async execute<T>(
    fn: () => Promise<T>,
    execOptions: ExecuteOptions<T> = {},
  ): Promise<T> {
    const state = this.state;
    if (state === 'open' || (state === 'half-open' && this.probeInFlight)) {
      throw new CircuitOpenError(this.options.name);
    }
    const isProbe = state === 'half-open';
    if (isProbe) this.probeInFlight = true;
    const epoch = this.openEpoch;
    const record = (failed: boolean) => {
      if (epoch !== this.openEpoch) return;
      if (failed) this.onFailure();
      else this.onSuccess();
    };
    try {
      let result: T;
      try {
        result = await fn();
      } catch (error) {
        record(this.isFailure(error));
        throw error;
      }
      record(execOptions.isFailureResult?.(result) ?? false);
      return result;
    } finally {
      if (isProbe) this.probeInFlight = false;
    }
  }

  private onSuccess() {
    this.consecutiveFailures = 0;
    if (this.currentState !== 'closed') this.transition('closed');
  }

  private onFailure() {
    this.consecutiveFailures++;
    if (
      this.currentState === 'half-open' ||
      (this.currentState === 'closed' &&
        this.consecutiveFailures >= this.options.failureThreshold)
    ) {
      this.openedAt = this.now();
      this.openEpoch++;
      this.transition('open');
    }
  }

  private transition(next: CircuitState) {
    this.currentState = next;
    const message = `${this.options.name} circuit ${next}`;
    if (next === 'open') this.logger.warn(message);
    else this.logger.log(message);
  }
}
