// Holding calculations (ETFs, stocks, crypto) with fractional units. Uses the
// Prisma Decimal (decimal.js) so as not to lose decimals with floats.

import { FinanceAccountType, Prisma } from '@prisma/client';
import {
  CRYPTO_SYMBOL_PATTERN,
  PERCENT_DECIMALS,
  PERCENT_SCALE,
  QUANTITY_DECIMALS,
} from './finance.constants';

const Decimal = Prisma.Decimal;
type DecimalLike = Prisma.Decimal | string | number;

/** Quantity bought with `investedCents` at `priceCents` per unit. */
export function quantityFromInvested(
  investedCents: number,
  priceCents: number,
): string {
  return new Decimal(investedCents)
    .div(priceCents)
    .toDecimalPlaces(QUANTITY_DECIMALS)
    .toFixed(QUANTITY_DECIMALS);
}

export interface HoldingMetrics {
  /** Decimal text with 6 places (e.g. "0.666152"). */
  quantity: string;
  /** quantity x lastPriceCents, rounded. null without a price. */
  valueCents: number | null;
  gainCents: number | null;
  gainPercent: number | null;
  /** Price of a whole unit (the same as lastPriceCents). */
  fullSharePriceCents: number | null;
  /** How much of a whole unit is held (0.666152 => 66.62). */
  percentOfFullShare: number;
}

const toPercent = (value: Prisma.Decimal) =>
  value.times(PERCENT_SCALE).toDecimalPlaces(PERCENT_DECIMALS).toNumber();

export function holdingMetrics(holding: {
  quantity: DecimalLike;
  lastPriceCents: number | null;
  costBasisCents: number | null;
}): HoldingMetrics {
  const quantity = new Decimal(holding.quantity);
  const price = holding.lastPriceCents;
  const valueCents =
    price === null ? null : quantity.times(price).toDecimalPlaces(0).toNumber();
  const cost = holding.costBasisCents;
  const gainCents =
    valueCents === null || cost === null ? null : valueCents - cost;
  return {
    quantity: quantity.toFixed(QUANTITY_DECIMALS),
    valueCents,
    gainCents,
    gainPercent:
      gainCents === null || !cost
        ? null
        : toPercent(new Decimal(gainCents).div(cost)),
    fullSharePriceCents: price,
    percentOfFullShare: toPercent(quantity),
  };
}

/**
 * Bucket where the value of a holding adds up: the linked account type;
 * without an account, CRYPTO for BASE-CURRENCY symbols (BTC-EUR) and
 * INVESTMENT for the rest.
 */
export function holdingBucket(
  symbol: string,
  accountType: FinanceAccountType | null,
): FinanceAccountType {
  if (accountType) return accountType;
  return CRYPTO_SYMBOL_PATTERN.test(symbol)
    ? FinanceAccountType.CRYPTO
    : FinanceAccountType.INVESTMENT;
}
