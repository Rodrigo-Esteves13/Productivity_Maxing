import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { ApprovalRuleSet } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  accessibleAreaWhere,
  assertAreaAccessible,
} from '../areas/area-access';
import {
  parseGradeScale,
  resolveRoundFinalGrade,
} from '../academic-programs/grade-average.util';
import type { ApprovalRules, CustomRule } from './approval-rules.types';
import { sanitizeCustomRules } from './custom-rules';
import {
  APPROVAL_PRESETS,
  APPROVAL_PRESET_KEYS,
  PRESET_GENERIC,
  genericRulesForScale,
  presetRules,
} from './presets';
import type { ApprovalPresetKey } from './presets';
import {
  UpsertApprovalRulesDto,
  type CustomRuleDto,
} from './dto/upsert-approval-rules.dto';
import { ApplyApprovalRulesToAreasDto } from './dto/apply-approval-rules-to-areas.dto';

/** Where the effective rules of a course came from. */
export type ApprovalRulesSource = 'area' | 'program' | 'generic';
export type ApprovalRulesScope = 'program' | 'area';

export interface ResolvedApprovalRules {
  rules: ApprovalRules;
  source: ApprovalRulesSource;
  /** Program used in the resolution (null if none was found). */
  programId: string | null;
}

export interface ApprovalRulesView {
  scope: ApprovalRulesScope;
  targetId: string;
  /** true if the user saved rules for this program/course. */
  isCustom: boolean;
  source: ApprovalRulesSource;
  rules: ApprovalRules;
}

export interface ApprovalPresetView {
  key: ApprovalPresetKey;
  rules: ApprovalRules;
}

type RuleRow = Pick<
  ApprovalRuleSet,
  | 'presetKey'
  | 'scaleMin'
  | 'scaleMax'
  | 'passMark'
  | 'rounding'
  | 'componentMinGrade'
  | 'secondThreshold'
  | 'maxBelowSecondThreshold'
  | 'hasExamTrack'
  | 'hasResitTrack'
  | 'customRules'
>;

export function rowToRules(row: RuleRow): ApprovalRules {
  return {
    presetKey: row.presetKey,
    scaleMin: row.scaleMin,
    scaleMax: row.scaleMax,
    passMark: row.passMark,
    rounding: row.rounding,
    componentMinGrade: row.componentMinGrade,
    secondThreshold: row.secondThreshold,
    maxBelowSecondThreshold: row.maxBelowSecondThreshold,
    hasExamTrack: row.hasExamTrack,
    hasResitTrack: row.hasResitTrack,
    customRules: sanitizeCustomRules(row.customRules),
  };
}

/**
 * Rules -> Prisma columns. customRules goes to the Json column; an empty list
 * saves NULL (DbNull) instead of an empty array.
 */
export function rulesToData(rules: ApprovalRules) {
  const { customRules, ...rest } = rules;
  return {
    ...rest,
    customRules: customRules?.length
      ? (customRules as unknown as Prisma.InputJsonValue)
      : Prisma.DbNull,
  };
}

function genericForGradeScale(
  gradeScale: string | null | undefined,
  roundFinalGrade: boolean,
) {
  const { min, max } = parseGradeScale(gradeScale ?? '');
  return genericRulesForScale(min, max, roundFinalGrade);
}

const isInScale = (value: number, rules: ApprovalRules) =>
  value >= rules.scaleMin && value <= rules.scaleMax;

/**
 * Final validation, after merging body + base. The DTO can only compare
 * fields that came together in the same body.
 */
export function assertRulesConsistent(rules: ApprovalRules): void {
  if (!(rules.scaleMax > rules.scaleMin)) {
    throw new BadRequestException('scaleMax must be greater than scaleMin.');
  }
  const scaled: [string, number | null][] = [
    ['passMark', rules.passMark],
    ['componentMinGrade', rules.componentMinGrade],
    ['secondThreshold', rules.secondThreshold],
  ];
  for (const [field, value] of scaled) {
    if (value !== null && !isInScale(value, rules)) {
      throw new BadRequestException(`${field} must be within the grade scale.`);
    }
  }
  for (const rule of rules.customRules ?? []) {
    if (!isInScale(rule.threshold, rules)) {
      throw new BadRequestException(
        'customRules threshold must be within the grade scale.',
      );
    }
  }
  if (
    rules.maxBelowSecondThreshold !== null &&
    rules.secondThreshold === null
  ) {
    throw new BadRequestException(
      'maxBelowSecondThreshold needs a secondThreshold.',
    );
  }
}

/**
 * Merges the body with the base. presetKey in the body swaps the base for the preset; the
 * remaining body fields override it. If the base is the generic preset and the
 * scale changes, the passing grade follows the scale (unless passMark is
 * explicit in the body).
 */
export function mergeRules(
  base: ApprovalRules,
  dto: UpsertApprovalRulesDto,
): ApprovalRules {
  let start: ApprovalRules = dto.presetKey
    ? presetRules(dto.presetKey)
    : { ...base };
  const scaleMin = dto.scaleMin ?? start.scaleMin;
  const scaleMax = dto.scaleMax ?? start.scaleMax;
  const scaleChanged =
    scaleMin !== start.scaleMin || scaleMax !== start.scaleMax;
  if (start.presetKey === PRESET_GENERIC && scaleChanged) {
    start = {
      ...start,
      passMark: genericRulesForScale(scaleMin, scaleMax).passMark,
    };
  }
  const pick = <K extends keyof ApprovalRules>(key: K): ApprovalRules[K] =>
    dto[key] === undefined ? start[key] : (dto[key] as ApprovalRules[K]);

  return {
    presetKey: dto.presetKey === undefined ? start.presetKey : dto.presetKey,
    scaleMin,
    scaleMax,
    passMark: pick('passMark'),
    rounding: pick('rounding'),
    componentMinGrade: pick('componentMinGrade'),
    secondThreshold: pick('secondThreshold'),
    maxBelowSecondThreshold: pick('maxBelowSecondThreshold'),
    hasExamTrack: pick('hasExamTrack'),
    hasResitTrack: pick('hasResitTrack'),
    customRules:
      dto.customRules === undefined
        ? (base.customRules ?? [])
        : dto.customRules.map(dtoToCustomRule),
  };
}

/** Normalizes the DTO item: absent optionals become null. */
function dtoToCustomRule(item: CustomRuleDto): CustomRule {
  return {
    kind: item.kind,
    threshold: item.threshold,
    maxBelow: item.kind === 'MAX_BELOW' ? (item.maxBelow ?? null) : null,
    labelContains: item.labelContains ?? null,
  };
}

const RULE_SELECT = {
  presetKey: true,
  scaleMin: true,
  scaleMax: true,
  passMark: true,
  rounding: true,
  componentMinGrade: true,
  secondThreshold: true,
  maxBelowSecondThreshold: true,
  hasExamTrack: true,
  hasResitTrack: true,
  customRules: true,
} as const;

const PERIOD_RULE_SELECT = { programId: true, roundFinalGrade: true } as const;

@Injectable()
export class ApprovalRulesService {
  constructor(private readonly prisma: PrismaService) {}

  listPresets(): ApprovalPresetView[] {
    return APPROVAL_PRESET_KEYS.map((key) => ({
      key,
      rules: { ...APPROVAL_PRESETS[key] },
    }));
  }

  // ---- Programa ----

  private async findOwnedProgramOrThrow(userId: string, programId: string) {
    const program = await this.prisma.academicProgram.findFirst({
      where: { id: programId, userId },
      select: { id: true, gradeScale: true, roundFinalGrade: true },
    });
    if (!program) throw new NotFoundException('Program not found.');
    return program;
  }

  private findProgramRuleSet(userId: string, programId: string) {
    return this.prisma.approvalRuleSet.findFirst({
      where: { userId, programId },
      select: RULE_SELECT,
    });
  }

  async getForProgram(
    userId: string,
    programId: string,
  ): Promise<ApprovalRulesView> {
    const program = await this.findOwnedProgramOrThrow(userId, programId);
    const row = await this.findProgramRuleSet(userId, programId);
    return {
      scope: 'program',
      targetId: programId,
      isCustom: Boolean(row),
      source: row ? 'program' : 'generic',
      rules: row
        ? rowToRules(row)
        : genericForGradeScale(program.gradeScale, program.roundFinalGrade),
    };
  }

  async upsertForProgram(
    userId: string,
    programId: string,
    dto: UpsertApprovalRulesDto,
  ): Promise<ApprovalRulesView> {
    const program = await this.findOwnedProgramOrThrow(userId, programId);
    const row = await this.findProgramRuleSet(userId, programId);
    const base = row
      ? rowToRules(row)
      : genericForGradeScale(program.gradeScale, program.roundFinalGrade);
    const rules = mergeRules(base, dto);
    assertRulesConsistent(rules);

    const saved = await this.prisma.approvalRuleSet.upsert({
      where: { userId_programId: { userId, programId } },
      create: { userId, programId, areaId: null, ...rulesToData(rules) },
      update: { ...rulesToData(rules) },
      select: RULE_SELECT,
    });
    return {
      scope: 'program',
      targetId: programId,
      isCustom: true,
      source: 'program',
      rules: rowToRules(saved),
    };
  }

  async removeForProgram(userId: string, programId: string): Promise<void> {
    await this.findOwnedProgramOrThrow(userId, programId);
    await this.prisma.approvalRuleSet.deleteMany({
      where: { userId, programId },
    });
  }

  // -- Course (override) ----

  async getForArea(userId: string, areaId: string): Promise<ApprovalRulesView> {
    await assertAreaAccessible(this.prisma, userId, areaId);
    const resolved = await this.resolveRulesForAreaWithSource(userId, areaId);
    return {
      scope: 'area',
      targetId: areaId,
      isCustom: resolved.source === 'area',
      source: resolved.source,
      rules: resolved.rules,
    };
  }

  async upsertForArea(
    userId: string,
    areaId: string,
    dto: UpsertApprovalRulesDto,
  ): Promise<ApprovalRulesView> {
    await assertAreaAccessible(this.prisma, userId, areaId);
    // No override yet, start from the effective rules (the program ones), so that
    // changing a single field does not reset the rest.
    const { rules: base } = await this.resolveRulesForAreaWithSource(
      userId,
      areaId,
    );
    const rules = mergeRules(base, dto);
    assertRulesConsistent(rules);

    const saved = await this.prisma.approvalRuleSet.upsert({
      where: { userId_areaId: { userId, areaId } },
      create: { userId, areaId, programId: null, ...rulesToData(rules) },
      update: { ...rulesToData(rules) },
      select: RULE_SELECT,
    });
    return {
      scope: 'area',
      targetId: areaId,
      isCustom: true,
      source: 'area',
      rules: rowToRules(saved),
    };
  }

  /**
   * Saves the same rules as an override on all courses accessible to the
   * user (own and global ones), at once. Only writes rows of the user.
   * With areaIds, only the chosen courses; ids of courses the user cannot
   * reach (belonging to others or nonexistent) are silently ignored, without revealing
   * whether they exist.
   */
  async upsertForAllAreas(
    userId: string,
    dto: ApplyApprovalRulesToAreasDto,
  ): Promise<{ count: number }> {
    const { areaIds, ...rulesDto } = dto;
    const rules = mergeRules(presetRules(PRESET_GENERIC), rulesDto);
    assertRulesConsistent(rules);

    const areas = await this.prisma.area.findMany({
      where: {
        ...accessibleAreaWhere(userId),
        ...(areaIds ? { id: { in: areaIds } } : {}),
      },
      select: { id: true },
    });
    await this.prisma.$transaction(
      areas.map(({ id: areaId }) =>
        this.prisma.approvalRuleSet.upsert({
          where: { userId_areaId: { userId, areaId } },
          create: { userId, areaId, programId: null, ...rulesToData(rules) },
          update: { ...rulesToData(rules) },
          select: { id: true },
        }),
      ),
    );
    return { count: areas.length };
  }

  async removeForArea(userId: string, areaId: string): Promise<void> {
    await assertAreaAccessible(this.prisma, userId, areaId);
    await this.prisma.approvalRuleSet.deleteMany({
      where: { userId, areaId },
    });
  }

  // ---- Resolucao (contrato N45-N47) ----

  /** course override > program rules > generic preset. */
  async resolveRulesForArea(
    userId: string,
    areaId: string,
  ): Promise<ApprovalRules> {
    return (await this.resolveRulesForAreaWithSource(userId, areaId)).rules;
  }

  async resolveRulesForAreaWithSource(
    userId: string,
    areaId: string,
  ): Promise<ResolvedApprovalRules> {
    const map = await this.resolveRulesForAreas(userId, [areaId]);
    return map.get(areaId) as ResolvedApprovalRules;
  }

  /**
   * Batch version (the risk endpoint resolves all courses at
   * once). Area is global, so the program comes from the user's Tasks in that
   * course (Task.periodId -> period.programId) and from the GradeComponents
   * (periodId). With several candidate programs: the active one first, then that
   * of the most recent task; the first one with saved rules wins.
   */
  async resolveRulesForAreas(
    userId: string,
    areaIds: string[],
  ): Promise<Map<string, ResolvedApprovalRules>> {
    const result = new Map<string, ResolvedApprovalRules>();
    const uniqueIds = [...new Set(areaIds)];
    if (uniqueIds.length === 0) return result;

    const overrides = await this.prisma.approvalRuleSet.findMany({
      where: { userId, areaId: { in: uniqueIds } },
      select: { ...RULE_SELECT, areaId: true },
    });
    for (const row of overrides) {
      if (!row.areaId) continue;
      result.set(row.areaId, {
        rules: rowToRules(row),
        source: 'area',
        programId: null,
      });
    }

    const pending = uniqueIds.filter((id) => !result.has(id));
    if (pending.length === 0) return result;

    const candidates = await this.loadProgramCandidates(userId, pending);
    const allProgramIds = [
      ...new Set([...candidates.programIds.values()].flat()),
    ];

    const [programRules, programs] = allProgramIds.length
      ? await Promise.all([
          this.prisma.approvalRuleSet.findMany({
            where: { userId, programId: { in: allProgramIds } },
            select: { ...RULE_SELECT, programId: true },
          }),
          this.prisma.academicProgram.findMany({
            where: { userId, id: { in: allProgramIds } },
            select: { id: true, gradeScale: true, roundFinalGrade: true },
          }),
        ])
      : [[], []];

    const rulesByProgram = new Map(
      programRules
        .filter((row) => row.programId)
        .map((row) => [row.programId as string, rowToRules(row)]),
    );
    const programById = new Map(programs.map((p) => [p.id, p]));

    for (const areaId of pending) {
      const ordered = candidates.programIds.get(areaId) ?? [];
      const withRules = ordered.find((id) => rulesByProgram.has(id));
      if (withRules) {
        result.set(areaId, {
          rules: { ...(rulesByProgram.get(withRules) as ApprovalRules) },
          source: 'program',
          programId: withRules,
        });
        continue;
      }
      const preferred = ordered[0] ?? null;
      const program = preferred ? programById.get(preferred) : undefined;
      // The (most recent) period of the course can override the program one.
      const periodOverride = preferred
        ? candidates.periodRounding.get(`${areaId}|${preferred}`)
        : undefined;
      result.set(areaId, {
        rules: genericForGradeScale(
          program?.gradeScale,
          resolveRoundFinalGrade(
            program?.roundFinalGrade ?? false,
            periodOverride,
          ),
        ),
        source: 'generic',
        programId: preferred,
      });
    }
    return result;
  }

  /**
   * Candidate programIds per areaId (in order of preference) and, per
   * "areaId|programId", the roundFinalGrade of the most recent period (null if
   * inherited from the program).
   */
  private async loadProgramCandidates(
    userId: string,
    areaIds: string[],
  ): Promise<{
    programIds: Map<string, string[]>;
    periodRounding: Map<string, boolean | null>;
  }> {
    const ownedPeriod = { program: { userId } };
    const [user, tasks, components] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { activeProgramId: true },
      }),
      this.prisma.task.findMany({
        where: {
          userId,
          areaId: { in: areaIds },
          periodId: { not: null },
          period: ownedPeriod,
        },
        select: { areaId: true, period: { select: PERIOD_RULE_SELECT } },
        distinct: ['areaId', 'periodId'],
        orderBy: { date: 'desc' },
      }),
      this.prisma.gradeComponent.findMany({
        where: { userId, areaId: { in: areaIds }, period: ownedPeriod },
        select: { areaId: true, period: { select: PERIOD_RULE_SELECT } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const map = new Map<string, string[]>();
    const periodRounding = new Map<string, boolean | null>();
    for (const row of [...tasks, ...components]) {
      const programId = row.period?.programId;
      if (!programId) continue;
      const roundingKey = `${row.areaId}|${programId}`;
      if (!periodRounding.has(roundingKey)) {
        periodRounding.set(roundingKey, row.period?.roundFinalGrade ?? null);
      }
      const list = map.get(row.areaId) ?? [];
      if (!list.includes(programId)) list.push(programId);
      map.set(row.areaId, list);
    }

    const activeProgramId = user?.activeProgramId ?? null;
    if (activeProgramId) {
      for (const [areaId, list] of map) {
        if (list.includes(activeProgramId)) {
          map.set(areaId, [
            activeProgramId,
            ...list.filter((id) => id !== activeProgramId),
          ]);
        }
      }
    }
    return { programIds: map, periodRounding };
  }
}
