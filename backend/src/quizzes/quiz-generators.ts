// Calculation generators (app code, never AI text). The quiz only stores
// WHICH types are enabled; the list is closed and the same on the client.
export const GENERATOR_KINDS = [
  'wildcard',
  'networkCmd',
  'networkMatch',
  'ospfCost',
  'spfPath',
  'routerId',
  'drBdr',
  'longestMatch',
  'subnetInfo',
  'usableHosts',
  'summarize',
  'binaryDecimal',
] as const;

export type GeneratorKind = (typeof GENERATOR_KINDS)[number];

export const isGeneratorKind = (v: unknown): v is GeneratorKind =>
  typeof v === 'string' && (GENERATOR_KINDS as readonly string[]).includes(v);

// Aggregated statistics key per type: gen-<kind>.
export const GENERATOR_STAT_PREFIX = 'gen-';
export const genStatKey = (kind: GeneratorKind): string =>
  `${GENERATOR_STAT_PREFIX}${kind}`;

// Known types, no duplicates, in enum order; ignores junk from the DB.
export function normalizeGenerators(raw: unknown): GeneratorKind[] {
  if (!Array.isArray(raw)) return [];
  const wanted = new Set<unknown>(raw);
  return GENERATOR_KINDS.filter((kind) => wanted.has(kind));
}
