// Grade scale stored as "min-max" (e.g. "0-20"). Without a valid maximum
// the Portuguese scale is assumed.
export const DEFAULT_SCALE_MAX = 20;

export function scaleMax(scale: string): number {
  const max = Number(scale.split('-')[1]);
  return Number.isFinite(max) && max > 0 ? max : DEFAULT_SCALE_MAX;
}
