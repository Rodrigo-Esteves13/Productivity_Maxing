// Changes to the approval rules draft (pure, used by the modal).
import {
  CUSTOM_RULES_MAX,
  emptyCustomRuleDraft,
  rulesToDraft,
  type ApprovalRulesDraft,
  type CustomRuleDraft,
} from './approvalRules';
import type { ApprovalRulesPreset } from '../api/approvalRulesService';

// Editing any value stops being the preset.
export function patchDraft(draft: ApprovalRulesDraft, changes: Partial<ApprovalRulesDraft>): ApprovalRulesDraft {
  return { ...draft, ...changes, presetKey: changes.presetKey ?? null };
}

// Choosing a preset fills everything. Presets bring no extra rules:
// they keep the ones the user already wrote.
export function applyPreset(draft: ApprovalRulesDraft | null, preset: ApprovalRulesPreset): ApprovalRulesDraft {
  const customRules = draft?.customRules ?? [];
  return {
    ...rulesToDraft({ ...preset.rules, presetKey: customRules.length > 0 ? null : preset.key }),
    customRules,
  };
}

export function patchCustomRule(
  draft: ApprovalRulesDraft,
  key: string,
  changes: Partial<CustomRuleDraft>,
): ApprovalRulesDraft {
  return {
    ...draft,
    presetKey: null,
    customRules: draft.customRules.map((rule) => (rule.key === key ? { ...rule, ...changes } : rule)),
  };
}

// At the extra rules limit returns the same draft.
export function addCustomRule(draft: ApprovalRulesDraft): ApprovalRulesDraft {
  if (draft.customRules.length >= CUSTOM_RULES_MAX) return draft;
  return { ...draft, presetKey: null, customRules: [...draft.customRules, emptyCustomRuleDraft()] };
}

export function removeCustomRule(draft: ApprovalRulesDraft, key: string): ApprovalRulesDraft {
  return { ...draft, presetKey: null, customRules: draft.customRules.filter((rule) => rule.key !== key) };
}
