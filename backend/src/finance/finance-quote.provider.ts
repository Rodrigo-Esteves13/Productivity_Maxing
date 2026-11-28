import { Injectable, Logger } from '@nestjs/common';
import {
  CENTS_PER_UNIT,
  MAX_DB_INT,
  QUOTE_MINOR_UNIT_CURRENCIES,
  QUOTE_PROVIDER_BASE_URL,
  QUOTE_SYMBOL_PATTERN,
  QUOTE_TIMEOUT_MS,
  QUOTE_USER_AGENT,
} from './finance.constants';
import {
  CircuitBreaker,
  CircuitOpenError,
} from '../common/circuit-breaker.util';
import {
  QUOTE_BREAKER_FAILURE_THRESHOLD,
  QUOTE_BREAKER_OPEN_MS,
  isProviderFailureStatus,
} from '../common/http-resilience.constants';

const QUOTE_CLIENT_NAME = 'Yahoo quotes';

/** Non-OK HTTP response from the provider (code only, never the body). */
class QuoteHttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

// Only provider failures open the circuit: a 404 for an unknown symbol
// is a valid response and does not count.
const isQuoteProviderFailure = (error: unknown) =>
  !(error instanceof QuoteHttpError) || isProviderFailureStatus(error.status);

export interface Quote {
  symbol: string;
  /** Price of a whole unit, in cents of `currency`. */
  priceCents: number;
  currency: string;
  fetchedAt: Date;
}

/** Quote provider. Never rejects: returns null when it fails. */
export interface QuoteProvider {
  fetchQuote(symbol: string): Promise<Quote | null>;
}

export const QUOTE_PROVIDER = Symbol('QUOTE_PROVIDER');

export const isValidQuoteSymbol = (symbol: string) =>
  QUOTE_SYMBOL_PATTERN.test(symbol);

// Only the fields we read from the chart endpoint.
interface ChartResponse {
  chart?: {
    result?: { meta?: { regularMarketPrice?: unknown; currency?: unknown } }[];
  };
}

/** Reads price and currency from the Yahoo response. Exported for tests. */
export function parseChartQuote(
  symbol: string,
  body: ChartResponse,
  now: Date,
): Quote | null {
  const meta = body.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  const rawCurrency = meta?.currency;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    return null;
  }
  if (typeof rawCurrency !== 'string') return null;
  // Exchanges that quote in subunits (GBp = pence) are converted to the base currency.
  const minor = QUOTE_MINOR_UNIT_CURRENCIES[rawCurrency];
  const currency = (minor?.currency ?? rawCurrency).toUpperCase();
  const unitPrice = price / (minor?.divisor ?? 1);
  const priceCents = Math.round(unitPrice * CENTS_PER_UNIT);
  // lastPriceCents is an Int: a larger price (BTC-KRW) broke the write.
  // 0 after rounding would give division by zero in investedCents.
  if (priceCents < 1 || priceCents > MAX_DB_INT) return null;
  return {
    symbol,
    priceCents,
    currency,
    fetchedAt: now,
  };
}

/**
 * Yahoo Finance chart endpoint (public, no key). Fixed host and symbol
 * validated by regex before entering the path: there is no SSRF. No
 * redirects, with timeout. Any failure goes to the log as a short warning.
 * With Yahoo down the circuit opens and requests return null immediately
 * (FinancePricesService keeps the last stored price).
 */
@Injectable()
export class YahooQuoteProvider implements QuoteProvider {
  private readonly logger = new Logger(YahooQuoteProvider.name);
  private readonly breaker = new CircuitBreaker({
    name: QUOTE_CLIENT_NAME,
    failureThreshold: QUOTE_BREAKER_FAILURE_THRESHOLD,
    openDurationMs: QUOTE_BREAKER_OPEN_MS,
    isFailure: isQuoteProviderFailure,
  });

  async fetchQuote(symbol: string): Promise<Quote | null> {
    if (!isValidQuoteSymbol(symbol)) return null;
    try {
      const body = await this.breaker.execute(async () => {
        const res = await fetch(
          `${QUOTE_PROVIDER_BASE_URL}${encodeURIComponent(symbol)}`,
          {
            headers: {
              Accept: 'application/json',
              'User-Agent': QUOTE_USER_AGENT,
            },
            redirect: 'error',
            signal: AbortSignal.timeout(QUOTE_TIMEOUT_MS),
          },
        );
        if (!res.ok) throw new QuoteHttpError(res.status);
        return (await res.json()) as ChartResponse;
      });
      return parseChartQuote(symbol, body, new Date());
    } catch (err) {
      // Circuit open: the state change was already logged once.
      if (err instanceof CircuitOpenError) return null;
      if (err instanceof QuoteHttpError) {
        this.logger.warn(`Quote ${symbol} failed with HTTP ${err.status}`);
        return null;
      }
      // Message only: the error object may carry headers.
      this.logger.warn(
        `Quote ${symbol} failed: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
      return null;
    }
  }
}
