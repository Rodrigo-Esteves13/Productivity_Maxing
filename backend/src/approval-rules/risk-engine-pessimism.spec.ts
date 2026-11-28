import { PRESET_PT_PT_ISMAI, presetRules } from './presets';
import { futureGradeModel, passCeilingPct } from './pass-probability';
import { computeCourseRisk } from './risk-engine';
import type {
  ApprovalRules,
  CourseRisk,
  CourseRiskInput,
  RiskComponentInput,
} from './approval-rules.types';

const ISMAI = presetRules(PRESET_PT_PT_ISMAI);
const NO_SITTINGS = { ...ISMAI, hasExamTrack: false, hasResitTrack: false };
const comp = (
  weightPct: number,
  grade: number | null,
  label = `C${weightPct}`,
): RiskComponentInput => ({ label, weightPct, grade });

function risk(
  components: RiskComponentInput[],
  rules: ApprovalRules = ISMAI,
): CourseRisk {
  const input: CourseRiskInput = {
    areaId: 'a',
    areaName: 'A',
    colorHex: '#7c3aed',
    rules,
    components,
    studiedMinutes: null,
    estimatedMinutes: null,
    absenceSharePct: null,
    absenceLimitPct: null,
    postponedCount: 0,
    teacher: null,
  };
  const result = computeCourseRisk(input);
  if (result === null) throw new Error('expected a verdict');
  return result;
}
const passOf = (r: CourseRisk) => 100 - r.score;

const codesOf = (r: CourseRisk) => r.reasons.map((x) => x.code);

describe('pessimism: weight still to assess never gives certainty', () => {
  it('15.5 average with 50% still to assess stays well below 99%', () => {
    const r = risk([
      comp(25, 15),
      comp(25, 16),
      comp(25, null),
      comp(25, null),
    ]);
    expect(passOf(r)).toBeLessThanOrEqual(passCeilingPct(50));
    expect(passOf(r)).toBeLessThan(90);
    expect(r.level).toBe('low');
    expect(r.score).toBeGreaterThan(0);
    expect(codesOf(r)).toContain('REMAINING_UNCERTAINTY');
    expect(
      r.reasons.find((x) => x.code === 'REMAINING_UNCERTAINTY')?.params,
    ).toEqual({ remaining: 50, count: 2, min: 6, second: 8, max: 1 });
  });

  it('without a minimum or threshold in the rules uses the generic warning', () => {
    const generic = {
      ...ISMAI,
      componentMinGrade: null,
      secondThreshold: null,
    };
    const r = risk([comp(50, 15.5), comp(50, null)], generic);
    expect(codesOf(r)).toContain('REMAINING_UNCERTAINTY_BASIC');
    expect(codesOf(r)).not.toContain('REMAINING_UNCERTAINTY');
  });

  it('with only a per-component minimum uses the MIN variant', () => {
    const minOnly = {
      ...ISMAI,
      secondThreshold: null,
      maxBelowSecondThreshold: null,
    };
    const r = risk([comp(50, 15.5), comp(50, null)], minOnly);
    expect(codesOf(r)).toContain('REMAINING_UNCERTAINTY_MIN');
  });

  it('external failure risk grows with weight: splitting does not multiply it', () => {
    const graded = [comp(25, 15), comp(25, 16)];
    const ten = passOf(
      risk(
        [...graded, ...Array.from({ length: 10 }, () => comp(5, null))],
        NO_SITTINGS,
      ),
    );
    const one = passOf(risk([...graded, comp(50, null)], NO_SITTINGS));
    expect(one - ten).toBeLessThan(25);
  });

  it('decided failure without a single test gives 0% chance', () => {
    const r = risk([comp(70, 6), comp(30, null)], NO_SITTINGS);
    expect(r.score).toBe(100);
    expect(passOf(r)).toBe(0);
  });

  it('the same with 50% not yet allocated to components assumes components', () => {
    const r = risk([comp(50, 15.5)]);
    expect(passOf(r)).toBeLessThan(90);
    expect(
      r.reasons.find((x) => x.code === 'REMAINING_UNCERTAINTY')?.params.count,
    ).toBe(2);
  });

  it('the less there is to assess, the closer to 100 (ceiling drops with weight)', () => {
    const little = passOf(risk([comp(45, 15), comp(45, 16), comp(10, null)]));
    const half = passOf(risk([comp(25, 15), comp(25, 16), comp(50, null)]));
    expect(little).toBeGreaterThan(half);
    expect(little).toBeLessThanOrEqual(passCeilingPct(10));
    expect(little).toBeLessThan(100);
  });

  it('with no weight to assess and rules met it can reach 100', () => {
    const r = risk([comp(50, 15), comp(50, 16)]);
    expect(passOf(r)).toBe(100);
    expect(r.reasons).toEqual([]);
  });

  it('6 num componente a 70% continua extremo', () => {
    const r = risk([comp(70, 6), comp(30, null)]);
    expect(r.level).toBe('extreme');
    expect(passOf(r)).toBeLessThan(25);
  });

  it('many small components never carry less risk than a single one (no single test)', () => {
    const graded = [comp(25, 15), comp(25, 16)];
    const small = Array.from({ length: 10 }, () => comp(5, null));
    const many = passOf(risk([...graded, ...small], NO_SITTINGS));
    const one = passOf(risk([...graded, comp(50, null)], NO_SITTINGS));
    expect(many).toBeLessThanOrEqual(one);
  });

  it('without history (one grade) the pessimistic prior weighs more than with three', () => {
    const one = futureGradeModel([{ grade: 15.5, share: 0.6 }], NO_SITTINGS);
    const three = futureGradeModel(
      [1, 2, 3].map(() => ({ grade: 15.5, share: 0.2 })),
      NO_SITTINGS,
    );
    expect(one.mean).toBeLessThan(three.mean);
    expect(one.mean).toBeLessThan(15.5);
    expect(one.sd).toBe(three.sd);
  });

  it('the single test (exam and resit) only mitigates the risk, it does not remove it', () => {
    const graded = [comp(25, 15), comp(25, 16), comp(25, null), comp(25, null)];
    const withSittings = passOf(risk(graded, ISMAI));
    const without = passOf(risk(graded, NO_SITTINGS));
    expect(withSittings).toBeGreaterThanOrEqual(without);
    expect(withSittings).toBeLessThan(100);
  });

  it('raising a grade never lowers the chance of passing', () => {
    const base = [comp(25, 15), comp(25, 16), comp(50, null)];
    const better = [comp(25, 20), comp(25, 16), comp(50, null)];
    expect(passOf(risk(better, NO_SITTINGS))).toBeGreaterThanOrEqual(
      passOf(risk(base, NO_SITTINGS)),
    );
  });

  it('no hard rules and a pass guaranteed even with zero on the rest: no risk', () => {
    const noRules = {
      ...ISMAI,
      componentMinGrade: null,
      secondThreshold: null,
      maxBelowSecondThreshold: null,
    };
    const r = risk([comp(90, 20), comp(10, null)], noRules);
    expect(r.score).toBe(0);
    expect(r.reasons).toEqual([]);
  });

  it('is deterministic: the same input always gives the same score', () => {
    const input = [comp(30, 14), comp(30, 12), comp(40, null)];
    expect(risk(input).score).toBe(risk(input).score);
  });
});
