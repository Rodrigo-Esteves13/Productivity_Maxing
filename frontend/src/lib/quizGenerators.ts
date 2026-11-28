// Calculation question generators (subnets, wildcards, OSPF). App code,
// never text from an AI: each question is rebuilt deterministically
// from (type, seed), like the GEN of the example quiz
// (ccna_ospf_quiz.html), ported and extended. The quiz only stores which generator
// types are enabled. All text goes through `t` (keys quizGen.<type>.*).
// Implementation in the quizGenerator*.ts files re-exported below.
export type { GeneratorKind, Translate, Rand, GeneratedQuestion } from './quizGeneratorIds';
export {
  GENERATOR_KINDS,
  GENERATOR_MIN_SEED,
  GENERATOR_MAX_SEED,
  isGeneratorKind,
  generatedId,
  generatorStatKey,
  parseGeneratedId,
  statKeyOf,
  newSeed,
} from './quizGeneratorIds';
export { mulberry32, randInt, pickOne, shuffleWith } from './quizGeneratorRandom';
export type { DrCandidate } from './quizGeneratorNet';
export {
  IPV4_BITS,
  ipToNumber,
  numberToIp,
  prefixMask,
  prefixWildcard,
  blockSize,
  networkOf,
  matchesWildcard,
  toBinaryOctet,
  OSPF_COST_MIN,
  OSPF_COST_MAX,
  ospfCost,
  summarizeNetworks,
  electDrBdr,
} from './quizGeneratorNet';
export { OSPF_DEFAULT_REFERENCE_MBPS } from './quizGeneratorOspf';
export type { SpfPath } from './quizGeneratorSpf';
export { SPF_EDGES, spfPaths } from './quizGeneratorSpf';
export { generateQuestion } from './quizGeneratorBuild';
