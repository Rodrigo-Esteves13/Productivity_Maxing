import { applyPlanScenario, loadScenarioGradedItems } from './grade-scenario';
import type { PlanComponentRow, PlanTaskRow } from './grade-scenario';
import { computeWeightedAverage } from './grade-average.util';
import type { PrismaService } from '../prisma/prisma.service';

const task = (over: Partial<PlanTaskRow>): PlanTaskRow => ({
  areaId: 'a1',
  periodId: 'p1',
  title: 'T',
  recurrenceFrequency: null,
  realGrade: null,
  weightPercentage: 50,
  targetGrade: null,
  isArchivedPeriod: false,
  ...over,
});

const component = (over: Partial<PlanComponentRow>): PlanComponentRow => ({
  areaId: 'a1',
  periodId: 'p1',
  weightPercentage: 10,
  aggregation: 'AVERAGE',
  bestOfCount: null,
  expectedEntries: null,
  grades: [],
  isArchivedPeriod: false,
  ...over,
});

describe('applyPlanScenario', () => {
  it('pending assessment uses the target; without a target, the course median', () => {
    const items = applyPlanScenario(
      [
        task({ title: 'A', realGrade: 10, weightPercentage: 25 }),
        task({ title: 'B', realGrade: 14, weightPercentage: 25 }),
        task({ title: 'C', realGrade: 18, weightPercentage: 25 }),
        task({ title: 'D', targetGrade: 16, weightPercentage: 15 }),
        task({ title: 'E', weightPercentage: 10 }),
      ],
      [],
    );
    const byTitle = new Map(items.map((i) => [i.title, i.realGrade]));
    expect(byTitle.get('D')).toBe(16);
    expect(byTitle.get('E')).toBe(14);
  });

  it('component without grades takes the median; an archived period is never filled in', () => {
    const items = applyPlanScenario(
      [
        task({ realGrade: 12 }),
        task({
          title: 'Velha',
          periodId: 'p0',
          targetGrade: 20,
          isArchivedPeriod: true,
        }),
      ],
      [component({}), component({ periodId: 'p0', isArchivedPeriod: true })],
    );
    expect(items.find((i) => i.title === 'Velha')).toBeUndefined();
    expect(items.filter((i) => i.title === undefined)).toEqual([
      expect.objectContaining({ periodId: 'p1', realGrade: 12 }),
    ]);
  });

  it('with no grade anywhere, items without a target are left out', () => {
    const items = applyPlanScenario([task({})], [component({})]);
    expect(items).toEqual([]);
  });

  it('tasks without weight and without grade are excluded (as in the real scenario)', () => {
    const items = applyPlanScenario(
      [
        task({ realGrade: 10 }),
        task({ title: 'No weight', weightPercentage: null, targetGrade: 20 }),
      ],
      [],
    );
    expect(computeWeightedAverage(items).average).toBe(10);
  });

  describe('roundInterimGrades', () => {
    const rows = () => ({
      tasks: [
        task({ title: 'Real', realGrade: 15.5 }),
        task({ title: 'Alvo', targetGrade: 12.5 }),
      ],
      components: [
        component({ grades: [14, 15] }),
        component({ grades: [14.5], expectedEntries: 2 }),
      ],
    });

    it('rounds only entered real grades when on', () => {
      const { tasks, components } = rows();
      const items = applyPlanScenario(tasks, components, true);
      const byTitle = new Map(items.map((i) => [i.title, i.realGrade]));
      expect(byTitle.get('Real')).toBe(16);
      // Target typed by the user (hypothetical): never rounded.
      expect(byTitle.get('Alvo')).toBe(12.5);
      const componentGrades = items
        .filter((i) => i.title === undefined)
        .map((i) => i.realGrade);
      // 14.5 real -> 15; the second takes the plan median (hypothetical), stays the same.
      expect(componentGrades[0]).toBe(15);
      // Course median [16, 14, 15, 14.5] = 14.75; average with 14.5 = 14.63
      // (2 decimals, computeComponentGrade). Without rounding to an integer.
      expect(componentGrades[1]).toBe(14.63);
    });

    it('changes nothing when off', () => {
      const { tasks, components } = rows();
      const items = applyPlanScenario(tasks, components, false);
      const byTitle = new Map(items.map((i) => [i.title, i.realGrade]));
      expect(byTitle.get('Real')).toBe(15.5);
      expect(byTitle.get('Alvo')).toBe(12.5);
      expect(items.filter((i) => i.title === undefined)[0].realGrade).toBe(
        14.5,
      );
    });
  });
});

describe('loadScenarioGradedItems (real)', () => {
  const prisma = () =>
    ({
      task: {
        findMany: jest.fn().mockResolvedValue([
          {
            realGrade: 15.5,
            weightPercentage: 50,
            areaId: 'a1',
            periodId: 'p1',
            title: 'T',
            recurrenceFrequency: null,
          },
        ]),
      },
      gradeComponent: {
        findMany: jest.fn().mockResolvedValue([
          {
            areaId: 'a1',
            periodId: 'p1',
            weightPercentage: 10,
            aggregation: 'AVERAGE',
            bestOfCount: null,
            entries: [{ grade: 14 }, { grade: 15 }],
          },
        ]),
      },
    }) as unknown as PrismaService;

  it('rounds each interim grade when on', async () => {
    const items = await loadScenarioGradedItems(prisma(), {}, {}, 'real', true);
    expect(items.map((i) => i.realGrade)).toEqual([16, 15]);
  });

  it('returns grades as they are when off', async () => {
    const items = await loadScenarioGradedItems(prisma(), {}, {}, 'real');
    expect(items.map((i) => i.realGrade)).toEqual([15.5, 14.5]);
  });
});
