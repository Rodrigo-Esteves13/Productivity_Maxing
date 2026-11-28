import {
  APPROVAL_PRESETS,
  APPROVAL_PRESET_KEYS,
  PRESET_GENERIC,
  PRESET_PT_PT_ISMAI,
  genericRulesForScale,
  isApprovalPresetKey,
  presetRules,
} from './presets';

describe('approval presets', () => {
  it('pt-PT-ismai: 0-20, passes with 10 rounded, extra rules and hints', () => {
    expect(APPROVAL_PRESETS[PRESET_PT_PT_ISMAI]).toEqual({
      presetKey: 'pt-PT-ismai',
      scaleMin: 0,
      scaleMax: 20,
      passMark: 10,
      rounding: 'UP_TO_INTEGER_AT_HALF',
      componentMinGrade: 6,
      secondThreshold: 8,
      maxBelowSecondThreshold: 1,
      hasExamTrack: true,
      hasResitTrack: true,
    });
  });

  it('generic: middle of the scale, no extra rules or hints', () => {
    expect(APPROVAL_PRESETS[PRESET_GENERIC]).toEqual({
      presetKey: 'generic',
      scaleMin: 0,
      scaleMax: 20,
      passMark: 10,
      rounding: 'NONE',
      componentMinGrade: null,
      secondThreshold: null,
      maxBelowSecondThreshold: null,
      hasExamTrack: false,
      hasResitTrack: false,
    });
  });

  it('generic acompanha a escala', () => {
    expect(genericRulesForScale(0, 100).passMark).toBe(50);
    expect(genericRulesForScale(1, 5).passMark).toBe(3);
  });

  it('generic rounds the final grade if roundFinalGrade is true', () => {
    expect(genericRulesForScale(0, 20).rounding).toBe('NONE');
    expect(genericRulesForScale(0, 20, false).rounding).toBe('NONE');
    expect(genericRulesForScale(0, 20, true).rounding).toBe(
      'UP_TO_INTEGER_AT_HALF',
    );
  });

  it('key list and type guard', () => {
    expect([...APPROVAL_PRESET_KEYS]).toEqual(['pt-PT-ismai', 'generic']);
    expect(isApprovalPresetKey('generic')).toBe(true);
    expect(isApprovalPresetKey('harvard')).toBe(false);
    expect(isApprovalPresetKey(3)).toBe(false);
  });

  it('presets are immutable and presetRules returns a copy', () => {
    expect(Object.isFrozen(APPROVAL_PRESETS[PRESET_PT_PT_ISMAI])).toBe(true);
    const copy = presetRules(PRESET_PT_PT_ISMAI);
    copy.passMark = 12;
    expect(APPROVAL_PRESETS[PRESET_PT_PT_ISMAI].passMark).toBe(10);
  });
});
