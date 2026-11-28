import { presetRules } from './presets';
import { applyRounding, computeCourseRisk } from './risk-engine';
import type {
  ApprovalRules,
  CourseRisk,
  CourseRiskInput,
  RiskComponentInput,
  RiskReasonCode,
} from './approval-rules.types';

// ISMAI-style rules (0-20, passes with 10 rounded, min 6, max 1 below 8)
// but without hints, to isolate continuous assessment.
const STRICT_RULES: ApprovalRules = {
  presetKey: null,
  scaleMin: 0,
  scaleMax: 20,
  passMark: 10,
  rounding: 'UP_TO_INTEGER_AT_HALF',
  componentMinGrade: 6,
  secondThreshold: 8,
  maxBelowSecondThreshold: 1,
  hasExamTrack: false,
  hasResitTrack: false,
};

// Generic: no optional rules, no hints.
const GENERIC_RULES: ApprovalRules = {
  presetKey: 'generic',
  scaleMin: 0,
  scaleMax: 20,
  passMark: 10,
  rounding: 'UP_TO_INTEGER_AT_HALF',
  componentMinGrade: null,
  secondThreshold: null,
  maxBelowSecondThreshold: null,
  hasExamTrack: false,
  hasResitTrack: false,
};

const comp = (
  weightPct: number,
  grade: number | null,
  label = `C${weightPct}`,
): RiskComponentInput => ({ label, weightPct, grade });

function input(overrides: Partial<CourseRiskInput> = {}): CourseRiskInput {
  return {
    areaId: 'area-1',
    areaName: 'Algebra',
    colorHex: '#7c3aed',
    rules: STRICT_RULES,
    components: [],
    studiedMinutes: null,
    estimatedMinutes: null,
    absenceSharePct: null,
    absenceLimitPct: null,
    postponedCount: 0,
    teacher: null,
    ...overrides,
  };
}

function risk(overrides: Partial<CourseRiskInput>): CourseRisk {
  const result = computeCourseRisk(input(overrides));
  if (result === null) throw new Error('expected a risk verdict');
  return result;
}

const codes = (r: CourseRisk): RiskReasonCode[] => r.reasons.map((x) => x.code);

const reason = (r: CourseRisk, code: RiskReasonCode) =>
  r.reasons.find((x) => x.code === code);

describe('applyRounding', () => {
  it('UP_TO_INTEGER_AT_HALF: 9.5 sobe, 9.49 desce', () => {
    expect(applyRounding(9.5, STRICT_RULES)).toBe(10);
    expect(applyRounding(9.49, STRICT_RULES)).toBe(9);
    expect(applyRounding(9.4, STRICT_RULES)).toBe(9);
  });

  it('tolerates floating-point error just below .5', () => {
    expect(applyRounding(9.499999999999998, STRICT_RULES)).toBe(10);
    expect(applyRounding((9.1 + 9.7 + 9.7) / 3, STRICT_RULES)).toBe(10);
  });

  it('NONE returns the value as is', () => {
    expect(applyRounding(9.49, { ...STRICT_RULES, rounding: 'NONE' })).toBe(
      9.49,
    );
  });
});

describe('computeCourseRisk: no data', () => {
  it('without components returns null', () => {
    expect(computeCourseRisk(input())).toBeNull();
  });

  it('components without a grade return null even with other signals', () => {
    expect(
      computeCourseRisk(
        input({
          components: [comp(40, null), comp(60, null)],
          studiedMinutes: 0,
          estimatedMinutes: 600,
          absenceSharePct: 40,
          absenceLimitPct: 25,
          postponedCount: 9,
          teacher: {
            name: 'Prof',
            avgWithTeacher: 0.3,
            avgOthers: 0.8,
            sampleWithTeacher: 10,
          },
        }),
      ),
    ).toBeNull();
  });

  it('a grade only in components without weight returns null', () => {
    expect(
      computeCourseRisk(input({ components: [comp(0, 12), comp(100, null)] })),
    ).toBeNull();
  });
});

describe('computeCourseRisk: worked example (6 on 70%, 30% missing)', () => {
  it('no exam or resit: extreme risk with HIGH_NEED', () => {
    const r = risk({ components: [comp(70, 6, 'Teste'), comp(30, null)] });
    // (9.5 * 100 - 6 * 70) / 30 = 17.67
    expect(r.neededOnRemaining).toBe(17.7);
    expect(['high', 'extreme']).toContain(r.level);
    expect(r.level).toBe('extreme');
    expect(r.track).toBe('CONTINUOUS');
    expect(r.currentAverage).toBe(6);
    expect(r.gradedWeightPct).toBe(70);
    expect(r.remainingWeightPct).toBe(30);
    // 6 with a minimum of 6 is not a violation.
    expect(codes(r)).not.toContain('COMPONENT_BELOW_MIN');
    expect(codes(r)[0]).toBe('HIGH_NEED_ON_REMAINING');
    expect(reason(r, 'HIGH_NEED_ON_REMAINING')?.params).toEqual({
      needed: 17.7,
      remaining: 30,
    });
    expect(reason(r, 'LOW_AVERAGE_SO_FAR')?.params).toEqual({
      average: 6,
      passMark: 10,
    });
  });

  it('with exam and resit (ISMAI preset): still extreme because of the grades', () => {
    // Requirement: 6 on 70% with 30% still to assess is extreme risk even with
    // exam and resit. The single test ceiling does not limit a needed grade of
    // 17.7/20 with a shown average of 6.
    const r = risk({
      rules: presetRules('pt-PT-ismai'),
      components: [comp(70, 6), comp(30, null)],
    });
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(r.level).toBe('extreme');
    expect(r.track).toBe('CONTINUOUS');
    expect(r.neededOnRemaining).toBe(17.7);
    expect(codes(r)[0]).toBe('HIGH_NEED_ON_REMAINING');
  });

  it('uses the raw pass mark (9.5) in the needed grade', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(50, 10), comp(50, null)],
    });
    // (9.5 - 5) / 0.5 = 9
    expect(r.neededOnRemaining).toBe(9);
    // At the medium threshold there is always a reason that explains it.
    expect(r.level === 'low' || r.reasons.length > 0).toBe(true);
  });

  it('good average with much left to do is low risk', () => {
    const r = risk({ components: [comp(40, 15), comp(60, null)] });
    expect(r.level).toBe('low');
    // Only the residual risk of what is left to assess, never a concrete cause.
    expect(codes(r)).toEqual(['REMAINING_UNCERTAINTY']);
  });
});

describe('computeCourseRisk: rounding boundary of the final grade', () => {
  it('9.4 final chumba (arredonda a 9)', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(50, 9.4), comp(50, 9.4)],
    });
    expect(r.level).toBe('extreme');
    expect(r.score).toBe(100);
    expect(r.neededOnRemaining).toBeNull();
    expect(codes(r)).toEqual(['LOW_AVERAGE_SO_FAR']);
    expect(reason(r, 'LOW_AVERAGE_SO_FAR')?.params).toEqual({
      average: 9.4,
      passMark: 10,
    });
  });

  it('9.5 final passa (arredonda a 10)', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(50, 9.5), comp(50, 9.5)],
    });
    expect(r.level).toBe('low');
    expect(r.score).toBe(0);
    expect(r.track).toBe('CONTINUOUS');
    expect(r.reasons).toEqual([]);
  });

  it('an average of 9.4999999 due to floating point passes', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(100 / 3, 9.1), comp(100 / 3, 9.7), comp(100 / 3, 9.7)],
    });
    expect(r.score).toBe(0);
    expect(r.remainingWeightPct).toBe(0);
  });

  it('an already passed course ignores study and postponements but not absences', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(100, 14)],
      studiedMinutes: 0,
      estimatedMinutes: 600,
      postponedCount: 5,
      absenceSharePct: 30,
      absenceLimitPct: 25,
    });
    expect(codes(r)).toEqual(['ABSENCE_OVER_LIMIT']);
    expect(r.level).toBe('low');
  });
});

describe('computeCourseRisk: regras duras', () => {
  it('a 5.9 component with minimum 6 triggers COMPONENT_BELOW_MIN', () => {
    const r = risk({
      components: [comp(30, 5.9, 'Mini-teste'), comp(70, null)],
    });
    expect(codes(r)[0]).toBe('COMPONENT_BELOW_MIN');
    expect(reason(r, 'COMPONENT_BELOW_MIN')?.params).toEqual({
      label: 'Mini-teste',
      grade: 5.9,
      min: 6,
    });
    // Without exam or resit the decided continuous assessment is a failure.
    expect(r.level).toBe('extreme');
    expect(r.neededOnRemaining).toBeNull();
  });

  it('a 6.0 component does not trigger COMPONENT_BELOW_MIN', () => {
    const r = risk({ components: [comp(30, 6), comp(70, null)] });
    expect(codes(r)).not.toContain('COMPONENT_BELOW_MIN');
    expect(r.track).toBe('CONTINUOUS');
    expect(r.neededOnRemaining).not.toBeNull();
  });

  it('two components below 8 trigger TOO_MANY_BELOW_SECOND_THRESHOLD', () => {
    const r = risk({
      components: [comp(25, 7), comp(25, 7.5), comp(50, null)],
    });
    expect(codes(r)).toContain('TOO_MANY_BELOW_SECOND_THRESHOLD');
    expect(reason(r, 'TOO_MANY_BELOW_SECOND_THRESHOLD')?.params).toEqual({
      count: 2,
      threshold: 8,
      max: 1,
    });
    expect(r.level).toBe('extreme');
  });

  it('exactly one below 8 does not trigger', () => {
    const r = risk({
      components: [comp(25, 7), comp(25, 12), comp(50, null)],
    });
    expect(codes(r)).not.toContain('TOO_MANY_BELOW_SECOND_THRESHOLD');
    expect(r.track).toBe('CONTINUOUS');
  });

  it('quota below 8 full: what is left must reach 8', () => {
    const r = risk({ components: [comp(50, 7), comp(50, null)] });
    // (9.5 - 3.5) / 0.5 = 12 > 8, the rule does not change the needed grade
    expect(r.neededOnRemaining).toBe(12);
    const easy = risk({
      components: [comp(50, 7.9), comp(10, 19), comp(40, null)],
    });
    // raw (9.5 - 3.95 - 1.9) / 0.4 = 9.125; the floor of 8 does not matter here
    expect(easy.neededOnRemaining).toBe(9.1);
    const floored = risk({
      components: [comp(50, 7.9), comp(30, 19), comp(20, null)],
    });
    // raw (9.5 - 3.95 - 5.7) / 0.2 < 0, but the rest has to be >= 8
    expect(floored.neededOnRemaining).toBe(8);
  });
});

describe('computeCourseRisk: exame e recurso (prova unica a 100%)', () => {
  const failed = [comp(40, 5), comp(60, null)];

  it('failed continuous assessment with exam and resit: EXAM, high', () => {
    const r = risk({
      rules: { ...STRICT_RULES, hasExamTrack: true, hasResitTrack: true },
      components: failed,
    });
    expect(r.track).toBe('EXAM');
    expect(r.level).toBe('high');
    expect(codes(r).slice(0, 2)).toEqual([
      'COMPONENT_BELOW_MIN',
      'ONLY_EXAM_TRACK_LEFT',
    ]);
    expect(reason(r, 'ONLY_EXAM_TRACK_LEFT')?.params).toEqual({
      track: 'EXAM',
    });
  });

  it('exam only: EXAM, more risk than exam + resit, still high', () => {
    const both = risk({
      rules: { ...STRICT_RULES, hasExamTrack: true, hasResitTrack: true },
      components: failed,
    });
    const examOnly = risk({
      rules: { ...STRICT_RULES, hasExamTrack: true },
      components: failed,
    });
    expect(examOnly.track).toBe('EXAM');
    expect(examOnly.level).toBe('high');
    expect(examOnly.score).toBeGreaterThan(both.score);
  });

  it('so recurso: RESIT', () => {
    const r = risk({
      rules: { ...STRICT_RULES, hasResitTrack: true },
      components: failed,
    });
    expect(r.track).toBe('RESIT');
    expect(r.level).toBe('high');
    expect(codes(r)).toContain('ONLY_EXAM_TRACK_LEFT');
    expect(reason(r, 'ONLY_EXAM_TRACK_LEFT')?.params).toEqual({
      track: 'RESIT',
    });
  });

  it('no exam or resit: extreme, without ONLY_EXAM_TRACK_LEFT', () => {
    const r = risk({ components: failed });
    expect(r.track).toBe('CONTINUOUS');
    expect(r.level).toBe('extreme');
    expect(r.score).toBe(100);
    expect(codes(r)).not.toContain('ONLY_EXAM_TRACK_LEFT');
  });

  it('impossible target with exam and average of 2: IMPOSSIBLE + ONLY_EXAM_TRACK_LEFT, extreme', () => {
    const r = risk({
      rules: { ...GENERIC_RULES, hasExamTrack: true },
      components: [comp(80, 2), comp(20, null)],
    });
    // (9.5 - 1.6) / 0.2 = 39.5 > 20; average 2 far below the pass mark:
    // severity from the grades, the exam does not limit the risk.
    expect(r.track).toBe('EXAM');
    expect(r.level).toBe('extreme');
    expect(codes(r).slice(0, 2)).toEqual([
      'IMPOSSIBLE_ON_REMAINING',
      'ONLY_EXAM_TRACK_LEFT',
    ]);
    expect(reason(r, 'IMPOSSIBLE_ON_REMAINING')?.params).toEqual({
      needed: 39.5,
      remaining: 20,
    });
    expect(r.neededOnRemaining).toBe(39.5);
  });
});

describe('computeCourseRisk: severity from grades (ISMAI preset, exam + resit)', () => {
  const ISMAI = presetRules('pt-PT-ismai');

  it('2/20 on 90%: impossible, EXAM, extreme', () => {
    const r = risk({ rules: ISMAI, components: [comp(90, 2), comp(10, null)] });
    // (9.5 * 100 - 2 * 90) / 10 = 77 > 20. 2 is below the minimum of 6, so the
    // listed cause is the hard rule; the severity comes from the grades.
    expect(r.track).toBe('EXAM');
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(r.level).toBe('extreme');
    expect(codes(r)).toContain('COMPONENT_BELOW_MIN');
    expect(reason(r, 'ONLY_EXAM_TRACK_LEFT')?.params).toEqual({
      track: 'EXAM',
    });
  });

  it('6/20 on 70%: extreme', () => {
    const r = risk({ rules: ISMAI, components: [comp(70, 6), comp(30, null)] });
    expect(r.score).toBeGreaterThanOrEqual(80);
    expect(r.level).toBe('extreme');
    expect(r.track).toBe('CONTINUOUS');
  });

  it('12/20 on 70%: low (only needs the per-component minimum)', () => {
    const r = risk({
      rules: ISMAI,
      components: [comp(70, 12), comp(30, null)],
    });
    // bruto (9.5 * 100 - 12 * 70) / 30 = 3.67; o minimo 6 manda
    expect(r.neededOnRemaining).toBe(6);
    expect(r.level).toBe('low');
    expect(r.track).toBe('CONTINUOUS');
  });

  it('hard rule with little weight assessed stays high, not extreme', () => {
    const r = risk({
      rules: ISMAI,
      components: [comp(30, 5.9, 'Mini-teste'), comp(70, null)],
    });
    expect(r.track).toBe('EXAM');
    expect(r.level).toBe('high');
    expect(r.score).toBeLessThan(80);
    expect(codes(r)).toContain('COMPONENT_BELOW_MIN');
    expect(codes(r)).toContain('ONLY_EXAM_TRACK_LEFT');
  });

  it('average near the pass mark with almost everything assessed stays below extreme', () => {
    // 9.4 on 99%: the needed grade on the remaining 1% is 19.4, but the shown
    // average is within decimals of the pass mark; the exam is realistic.
    const r = risk({
      rules: ISMAI,
      components: [comp(99, 9.4), comp(1, null)],
    });
    expect(r.score).toBeLessThan(80);
    expect(r.level).toBe('high');
  });

  it('settled final grade of 9.4: EXAM, high (not extreme)', () => {
    const r = risk({ rules: ISMAI, components: [comp(100, 9.4)] });
    expect(r.track).toBe('EXAM');
    expect(r.level).toBe('high');
  });

  it('settled final grade of 2: extreme even with exam (consistent with 2 on 90%)', () => {
    const closed = risk({ rules: ISMAI, components: [comp(100, 2)] });
    const open = risk({
      rules: ISMAI,
      components: [comp(90, 2), comp(10, null)],
    });
    expect(closed.level).toBe('extreme');
    expect(closed.score).toBeGreaterThanOrEqual(open.score);
  });
});

describe('computeCourseRisk: residual weight to assess (33.33 x3)', () => {
  const thirds = (grade: number) => [
    comp(33.33, grade),
    comp(33.33, grade),
    comp(33.33, grade),
  ];

  it('9.5 x3 fecha e passa: score 0', () => {
    const r = risk({
      rules: presetRules('pt-PT-ismai'),
      components: thirds(9.5),
    });
    expect(r.score).toBe(0);
    expect(r.level).toBe('low');
    expect(r.track).toBe('CONTINUOUS');
    expect(r.reasons).toEqual([]);
    expect(r.neededOnRemaining).toBeNull();
    expect(r.remainingWeightPct).toBe(0);
  });

  it('9.4 x3 settles and fails, without "needs 6009 on 0%"', () => {
    const r = risk({ rules: GENERIC_RULES, components: thirds(9.4) });
    expect(r.neededOnRemaining).toBeNull();
    expect(codes(r)).not.toContain('IMPOSSIBLE_ON_REMAINING');
    expect(codes(r)).not.toContain('HIGH_NEED_ON_REMAINING');
    expect(codes(r)).toEqual(['LOW_AVERAGE_SO_FAR']);
    expect(r.score).toBe(100);
    expect(r.remainingWeightPct).toBe(0);
  });

  it('9.4 x3 with exam: continuous stays failed, EXAM hint', () => {
    const r = risk({
      rules: presetRules('pt-PT-ismai'),
      components: thirds(9.4),
    });
    expect(r.track).toBe('EXAM');
    expect(r.neededOnRemaining).toBeNull();
  });

  it('14 x3 settles: no visible needed grade', () => {
    const r = risk({
      rules: presetRules('pt-PT-ismai'),
      components: thirds(14),
    });
    expect(r.score).toBe(0);
    expect(r.neededOnRemaining).toBeNull();
  });

  it('above the tolerance (99% assessed) does not settle yet', () => {
    const r = risk({ rules: GENERIC_RULES, components: [comp(99, 12)] });
    expect(r.remainingWeightPct).toBe(1);
    expect(r.neededOnRemaining).not.toBeNull();
  });
});

describe('computeCourseRisk: shown average never contradicts the pass result', () => {
  it('NONE: settled 9.96 shows 9.9 below 10, not 10 below 10', () => {
    const r = risk({
      rules: { ...GENERIC_RULES, rounding: 'NONE' },
      components: [comp(100, 9.96)],
    });
    expect(reason(r, 'LOW_AVERAGE_SO_FAR')?.params).toEqual({
      average: 9.9,
      passMark: 10,
    });
  });

  it('half up: open 9.46 shows 9.4, not 9.5', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(50, 9.46), comp(50, null)],
    });
    expect(reason(r, 'LOW_AVERAGE_SO_FAR')?.params).toEqual({
      average: 9.4,
      passMark: 10,
    });
  });
});

describe('computeCourseRisk: outras escalas', () => {
  const scale100: ApprovalRules = {
    ...GENERIC_RULES,
    scaleMax: 100,
    passMark: 50,
  };
  const scale10: ApprovalRules = {
    ...GENERIC_RULES,
    scaleMax: 10,
    passMark: 5,
  };

  it('0-100, passes with 50: 49.5 passes, 49.4 fails', () => {
    expect(risk({ rules: scale100, components: [comp(100, 49.5)] }).score).toBe(
      0,
    );
    const fail = risk({ rules: scale100, components: [comp(100, 49.4)] });
    expect(fail.level).toBe('extreme');
    expect(reason(fail, 'LOW_AVERAGE_SO_FAR')?.params).toEqual({
      average: 49.4,
      passMark: 50,
    });
  });

  it('0-10, passes with 5: 4.5 passes, 4.4 fails', () => {
    expect(risk({ rules: scale10, components: [comp(100, 4.5)] }).score).toBe(
      0,
    );
    expect(risk({ rules: scale10, components: [comp(100, 4.4)] }).level).toBe(
      'extreme',
    );
  });

  it('0-100: needed grade on the rest in the right scale', () => {
    const r = risk({
      rules: scale100,
      components: [comp(50, 40), comp(50, null)],
    });
    // (49.5 - 20) / 0.5 = 59
    expect(r.neededOnRemaining).toBe(59);
  });

  it('0-100: the worked example (30 on 70%) gives the same level', () => {
    const r = risk({
      rules: scale100,
      components: [comp(70, 30), comp(30, null)],
    });
    expect(['high', 'extreme']).toContain(r.level);
    expect(codes(r)).toContain('HIGH_NEED_ON_REMAINING');
  });

  it('NONE rounding: passes only with the exact grade', () => {
    const none: ApprovalRules = { ...GENERIC_RULES, rounding: 'NONE' };
    expect(risk({ rules: none, components: [comp(100, 9.9)] }).level).toBe(
      'extreme',
    );
    expect(risk({ rules: none, components: [comp(100, 10)] }).score).toBe(0);
  });
});

describe('computeCourseRisk: regras genericas (opcionais a null)', () => {
  it('very low grades do not violate rules that do not exist', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(30, 3), comp(30, 18), comp(40, null)],
    });
    expect(codes(r)).not.toContain('COMPONENT_BELOW_MIN');
    expect(codes(r)).not.toContain('TOO_MANY_BELOW_SECOND_THRESHOLD');
    expect(r.track).toBe('CONTINUOUS');
    // (9.5 - 0.9 - 5.4) / 0.4 = 8
    expect(r.neededOnRemaining).toBe(8);
  });

  it('secondary threshold without a maximum is not a rule', () => {
    const r = risk({
      rules: { ...GENERIC_RULES, secondThreshold: 8 },
      components: [comp(25, 7), comp(25, 7), comp(50, null)],
    });
    expect(codes(r)).not.toContain('TOO_MANY_BELOW_SECOND_THRESHOLD');
  });
});

describe('computeCourseRisk: absolute weights (what is missing to 100% is still to assess)', () => {
  it('only one 70% component with 6, nothing else entered: 30% missing', () => {
    const r = risk({ components: [comp(70, 6, 'Teste')] });
    expect(r.gradedWeightPct).toBe(70);
    expect(r.remainingWeightPct).toBe(30);
    // (9.5 * 100 - 6 * 70) / 30 = 17.67
    expect(r.neededOnRemaining).toBeGreaterThanOrEqual(17.7);
    expect(['high', 'extreme']).toContain(r.level);
    expect(r.track).toBe('CONTINUOUS');
    expect(codes(r)[0]).toBe('HIGH_NEED_ON_REMAINING');
  });

  it('30 + 30 with one assessed: 30% assessed, 70% to assess', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(30, 12), comp(30, null)],
    });
    expect(r.gradedWeightPct).toBe(30);
    expect(r.remainingWeightPct).toBe(70);
    // (9.5 - 3.6) / 0.7 = 8.43
    expect(r.neededOnRemaining).toBe(8.4);
  });

  it('sum of 60 fully assessed does not settle the final grade', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(30, 12), comp(30, 14)],
    });
    expect(r.gradedWeightPct).toBe(60);
    expect(r.remainingWeightPct).toBe(40);
    expect(r.track).toBe('CONTINUOUS');
    // (9.5 - 7.8) / 0.4 = 4.25
    expect(r.neededOnRemaining).toBeCloseTo(4.25, 0);
  });

  it('pesos fracionarios 12.5 / 37.5 / 50', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(12.5, 10), comp(37.5, 10), comp(50, null)],
    });
    expect(r.gradedWeightPct).toBe(50);
    expect(r.neededOnRemaining).toBe(9);
  });

  it('33.3 + 33.3 + 33.4 all assessed settle the final grade', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(33.3, 10), comp(33.3, 10), comp(33.4, 10)],
    });
    expect(r.remainingWeightPct).toBe(0);
    expect(r.neededOnRemaining).toBeNull();
    expect(r.score).toBe(0);
  });

  it('sum above 100 divides by the sum', () => {
    const r = risk({
      rules: GENERIC_RULES,
      components: [comp(100, 12), comp(50, null)],
    });
    expect(r.gradedWeightPct).toBe(66.7);
    expect(r.remainingWeightPct).toBe(33.3);
  });
});

describe('computeCourseRisk: sinais secundarios', () => {
  const borderline = [comp(40, 9), comp(60, null)];

  it('study, absence and postponement params', () => {
    const r = risk({
      components: borderline,
      studiedMinutes: 120.4,
      estimatedMinutes: 600,
      absenceSharePct: 21.25,
      absenceLimitPct: 25,
      postponedCount: 3,
    });
    expect(reason(r, 'LOW_STUDY_TIME')?.params).toEqual({
      studied: 120,
      estimated: 600,
    });
    expect(reason(r, 'ABSENCE_NEAR_LIMIT')?.params).toEqual({
      share: 21.3,
      limit: 25,
    });
    expect(reason(r, 'POSTPONED_TASKS')?.params).toEqual({ count: 3 });
  });

  it('absences over the limit: ABSENCE_OVER_LIMIT', () => {
    const r = risk({
      components: borderline,
      absenceSharePct: 30,
      absenceLimitPct: 25,
    });
    expect(codes(r)).toContain('ABSENCE_OVER_LIMIT');
    expect(codes(r)).not.toContain('ABSENCE_NEAR_LIMIT');
  });

  it('absences far from the limit and enough study produce no reasons', () => {
    const r = risk({
      components: borderline,
      absenceSharePct: 10,
      absenceLimitPct: 25,
      studiedMinutes: 400,
      estimatedMinutes: 600,
      postponedCount: 1,
    });
    expect(codes(r)).not.toContain('ABSENCE_NEAR_LIMIT');
    expect(codes(r)).not.toContain('LOW_STUDY_TIME');
    expect(codes(r)).not.toContain('POSTPONED_TASKS');
  });

  it('secondary signals raise the score but alone do not reach high', () => {
    const calm = risk({ components: [comp(40, 15), comp(60, null)] });
    const noisy = risk({
      components: [comp(40, 15), comp(60, null)],
      studiedMinutes: 0,
      estimatedMinutes: 600,
      absenceSharePct: 40,
      absenceLimitPct: 25,
      postponedCount: 10,
    });
    expect(noisy.score).toBeGreaterThan(calm.score);
    expect(['low', 'medium']).toContain(noisy.level);
  });

  it('reasons sorted by impact (grade cause first)', () => {
    const r = risk({
      components: [comp(70, 6), comp(30, null)],
      postponedCount: 3,
    });
    expect(codes(r)).toEqual([
      'HIGH_NEED_ON_REMAINING',
      'LOW_AVERAGE_SO_FAR',
      'POSTPONED_TASKS',
      'REMAINING_UNCERTAINTY',
    ]);
  });
});

describe('computeCourseRisk: history with the teacher (0-1 averages)', () => {
  // avgWithTeacher/avgOthers arrive normalized 0-1 (fraction of the scale).
  const harshTeacher = {
    name: 'Prof. Silva',
    avgWithTeacher: 0.4,
    avgOthers: 0.75,
    sampleWithTeacher: 6,
  };

  it('alone it is not decisive: without other risk it does not move the score', () => {
    const base = {
      rules: GENERIC_RULES,
      components: [comp(60, 18), comp(40, null)],
    };
    const without = risk(base);
    const withTeacher = risk({ ...base, teacher: harshTeacher });
    // Passes even with 0 on the rest and without hard rules: the teacher alone moves nothing.
    expect(without.score).toBe(0);
    expect(withTeacher.score).toBe(without.score);
    expect(withTeacher.level).toBe('low');
    // Continua informativo.
    expect(codes(withTeacher)).toContain('TEACHER_HISTORY_LOWER');
  });

  it('with good grades the level does not change', () => {
    const base = { components: [comp(50, 16), comp(50, null)] };
    const without = risk(base);
    const withTeacher = risk({ ...base, teacher: harshTeacher });
    expect(withTeacher.level).toBe(without.level);
    expect(withTeacher.level).toBe('low');
    expect(withTeacher.score - without.score).toBeLessThanOrEqual(1);
  });

  it('params converted to the course scale', () => {
    const r = risk({
      components: [comp(40, 7), comp(60, null)],
      teacher: harshTeacher,
    });
    expect(reason(r, 'TEACHER_HISTORY_LOWER')?.params).toEqual({
      teacher: 'Prof. Silva',
      withTeacher: 8,
      others: 15,
    });
  });

  it('with existing risk it adds little (at most 5 points)', () => {
    const base = { components: [comp(40, 7), comp(60, null)] };
    const without = risk(base);
    const withTeacher = risk({ ...base, teacher: harshTeacher });
    expect(withTeacher.score).toBeGreaterThan(without.score);
    expect(withTeacher.score - without.score).toBeLessThanOrEqual(5);
    expect(codes(withTeacher)[0]).not.toBe('TEACHER_HISTORY_LOWER');
  });

  it('small sample or small margin is ignored', () => {
    const base = { components: [comp(40, 7), comp(60, null)] };
    const small = risk({
      ...base,
      teacher: { ...harshTeacher, sampleWithTeacher: 2 },
    });
    const close = risk({
      ...base,
      teacher: { ...harshTeacher, avgWithTeacher: 0.7 },
    });
    expect(codes(small)).not.toContain('TEACHER_HISTORY_LOWER');
    expect(codes(close)).not.toContain('TEACHER_HISTORY_LOWER');
  });

  it('0-100: params on the 0-100 scale', () => {
    const r = risk({
      rules: { ...GENERIC_RULES, scaleMax: 100, passMark: 50 },
      components: [comp(40, 35), comp(60, null)],
      teacher: harshTeacher,
    });
    expect(reason(r, 'TEACHER_HISTORY_LOWER')?.params).toMatchObject({
      withTeacher: 40,
      others: 75,
    });
  });
});

describe('computeCourseRisk: regras custom', () => {
  it('[] changes nothing compared with rules without customRules', () => {
    const components = [comp(40, 12, 'Teste 1'), comp(30, 7, 'Trabalho')];
    expect(
      risk({ rules: { ...STRICT_RULES, customRules: [] }, components }),
    ).toEqual(risk({ components }));
  });

  it('violated MAX_BELOW decides continuous assessment, one reason per rule', () => {
    const r = risk({
      rules: {
        ...GENERIC_RULES,
        hasExamTrack: true,
        customRules: [
          {
            kind: 'MAX_BELOW',
            threshold: 10,
            maxBelow: 0,
            labelContains: 'teste',
          },
          {
            kind: 'GROUP_AVG_MIN',
            threshold: 12,
            maxBelow: null,
            labelContains: 'Téste',
          },
          {
            kind: 'MAX_BELOW',
            threshold: 5,
            maxBelow: 0,
            labelContains: null,
          },
        ],
      },
      components: [
        comp(30, 9, 'TESTE 1'),
        comp(30, 13, 'teste 2'),
        comp(20, 18, 'Trabalho'),
      ],
    });
    expect(r.track).toBe('EXAM');
    expect(r.level).toBe('high');
    const custom = r.reasons.filter((x) => x.code === 'CUSTOM_RULE_VIOLATED');
    // Group average = 11 < 12 violates; nothing below 5.
    expect(custom.map((x) => x.params)).toEqual([
      { rule: 'max 0 < 10 "teste"' },
      { rule: 'avg >= 12 "Téste"' },
    ]);
  });

  it('without a custom violation continuous assessment stays open', () => {
    const r = risk({
      rules: {
        ...GENERIC_RULES,
        customRules: [
          {
            kind: 'GROUP_AVG_MIN',
            threshold: 10,
            maxBelow: null,
            labelContains: 'exame',
          },
        ],
      },
      components: [comp(50, 14, 'Teste 1')],
    });
    expect(r.track).toBe('CONTINUOUS');
    expect(codes(r)).not.toContain('CUSTOM_RULE_VIOLATED');
  });

  it('custom rules remove the "cannot fail" certainty', () => {
    const components = [comp(80, 20, 'Teste 1')];
    const plain = risk({ rules: GENERIC_RULES, components });
    const custom = risk({
      rules: {
        ...GENERIC_RULES,
        customRules: [
          {
            kind: 'GROUP_AVG_MIN',
            threshold: 10,
            maxBelow: null,
            labelContains: 'exame',
          },
        ],
      },
      components,
    });
    expect(plain.score).toBe(0);
    expect(custom.score).toBeGreaterThan(0);
    expect(codes(custom)).toContain('REMAINING_UNCERTAINTY_BASIC');
  });
});

describe('computeCourseRisk: result shape', () => {
  it('copies the course identity and keeps the score 0-100', () => {
    const r = risk({ components: [comp(100, 0)] });
    expect(r).toMatchObject({
      areaId: 'area-1',
      areaName: 'Algebra',
      colorHex: '#7c3aed',
    });
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(100);
  });

  it('invalid scale returns null', () => {
    expect(
      computeCourseRisk(
        input({
          rules: { ...GENERIC_RULES, scaleMin: 10, scaleMax: 10 },
          components: [comp(100, 10)],
        }),
      ),
    ).toBeNull();
  });
});
