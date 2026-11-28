import type { ApprovalRounding, ApprovalRules } from './approval-rules.types';

// Approval rule presets (N46). They are only data: the risk engine knows
// nothing about universities, it always reads an ApprovalRules.

export const PRESET_PT_PT_ISMAI = 'pt-PT-ismai';
export const PRESET_GENERIC = 'generic';

export const APPROVAL_PRESET_KEYS = [
  PRESET_PT_PT_ISMAI,
  PRESET_GENERIC,
] as const;
export type ApprovalPresetKey = (typeof APPROVAL_PRESET_KEYS)[number];

export const APPROVAL_ROUNDINGS = ['NONE', 'UP_TO_INTEGER_AT_HALF'] as const;

// Default scale of the app (same as the default of AcademicProgram.gradeScale).
export const DEFAULT_SCALE_MIN = 0;
export const DEFAULT_SCALE_MAX = 20;

// DTO limits: real scales go from 0-5 to 0-100; 1000 covers everything without
// accepting absurd numbers.
export const APPROVAL_SCALE_LIMIT = 1000;
export const MAX_BELOW_SECOND_THRESHOLD_LIMIT = 50;

// AcademicProgram/AcademicPeriod.roundFinalGrade (true) = rounds the final
// grade to an integer (9.5 -> 10), like the rest of the app.
const ROUNDING_BY_FINAL_GRADE_FLAG: Readonly<
  Record<'true' | 'false', ApprovalRounding>
> = { true: 'UP_TO_INTEGER_AT_HALF', false: 'NONE' };

/**
 * "Pass at the middle of the scale" rules, no extra rules or hints. Rounding
 * follows the effective roundFinalGrade of the program/period.
 */
export function genericRulesForScale(
  scaleMin: number,
  scaleMax: number,
  roundFinalGrade: boolean = false,
): ApprovalRules {
  return {
    presetKey: PRESET_GENERIC,
    scaleMin,
    scaleMax,
    passMark: scaleMin + (scaleMax - scaleMin) / 2,
    rounding: ROUNDING_BY_FINAL_GRADE_FLAG[`${roundFinalGrade}`],
    componentMinGrade: null,
    secondThreshold: null,
    maxBelowSecondThreshold: null,
    hasExamTrack: false,
    hasResitTrack: false,
  };
}

/**
 * ISMAI (pt-PT): 0-20 scale, passes with 10 after rounding (9.5 -> 10), no
 * component below 6, at most one below 8, with exam and resit.
 */
const PT_PT_ISMAI_RULES: ApprovalRules = {
  presetKey: PRESET_PT_PT_ISMAI,
  scaleMin: 0,
  scaleMax: 20,
  passMark: 10,
  rounding: 'UP_TO_INTEGER_AT_HALF',
  componentMinGrade: 6,
  secondThreshold: 8,
  maxBelowSecondThreshold: 1,
  hasExamTrack: true,
  hasResitTrack: true,
};

export const APPROVAL_PRESETS: Readonly<
  Record<ApprovalPresetKey, Readonly<ApprovalRules>>
> = Object.freeze({
  [PRESET_PT_PT_ISMAI]: Object.freeze({ ...PT_PT_ISMAI_RULES }),
  [PRESET_GENERIC]: Object.freeze(
    genericRulesForScale(DEFAULT_SCALE_MIN, DEFAULT_SCALE_MAX),
  ),
});

export function isApprovalPresetKey(key: unknown): key is ApprovalPresetKey {
  return (
    typeof key === 'string' &&
    (APPROVAL_PRESET_KEYS as readonly string[]).includes(key)
  );
}

/** Mutable copy of a preset (never return the frozen object). */
export function presetRules(key: ApprovalPresetKey): ApprovalRules {
  return { ...APPROVAL_PRESETS[key] };
}
