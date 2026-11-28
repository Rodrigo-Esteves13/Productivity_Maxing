import { bulkRescheduleTasks } from './bulk-reschedule.util';

interface UpdateManyArgs {
  where: Record<string, unknown>;
  data: Record<string, unknown>;
}

function makePrisma() {
  const updateMany = jest
    .fn<Promise<{ count: number }>, [UpdateManyArgs]>()
    .mockResolvedValueOnce({ count: 0 })
    .mockResolvedValueOnce({ count: 2 })
    .mockResolvedValueOnce({ count: 1 });
  const prisma = {
    task: { updateMany },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  return { prisma, updateMany };
}

describe('bulkRescheduleTasks', () => {
  const date = new Date('2026-10-21T00:00:00.000Z');

  it('only increments postponedCount on tasks whose date moves forward', async () => {
    const { prisma, updateMany } = makePrisma();
    const result = await bulkRescheduleTasks(
      prisma as never,
      'user-1',
      ['a', 'b', 'c'],
      date,
    );

    expect(result).toEqual({ count: 3 });
    expect(updateMany).toHaveBeenCalledTimes(3);
    const [handIn, later, earlier] = updateMany.mock.calls.map(
      ([args]) => args,
    );
    // Two phases: the submission that would fall after the new date moves to it.
    expect(handIn.where.submissionDate).toEqual({ gt: date });
    expect(handIn.data).toEqual({ submissionDate: date });
    expect(later.where.date).toEqual({ lt: date });
    // Only real deadlines count as postponed (unscheduled/surprise guesses do not).
    expect(later.where.dateCertainty).toEqual({ in: ['EXACT', 'APPROXIMATE'] });
    expect(later.data).toEqual({ date, postponedCount: { increment: 1 } });
    expect(earlier.where.OR).toEqual([
      { date: { gte: date } },
      { NOT: { dateCertainty: { in: ['EXACT', 'APPROXIMATE'] } } },
    ]);
    expect(earlier.data).toEqual({ date });
  });

  it('always limits to the owner and leaves completed ones out', async () => {
    const { prisma, updateMany } = makePrisma();
    await bulkRescheduleTasks(prisma as never, 'user-1', ['a'], date);

    for (const [args] of updateMany.mock.calls) {
      expect(args.where.userId).toBe('user-1');
      expect(args.where.id).toEqual({ in: ['a'] });
      expect(args.where.progressStatus).toEqual({ not: 'COMPLETED' });
    }
  });
});
