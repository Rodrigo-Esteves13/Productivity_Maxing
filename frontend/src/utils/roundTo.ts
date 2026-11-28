// Rounds to N decimal places (default 1). A single place for this,
// instead of `Math.round(n * 10) / 10` repeated across files.
const DEFAULT_DECIMALS = 1;

export function roundTo(value: number, decimals: number = DEFAULT_DECIMALS): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
