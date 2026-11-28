import { PrismaService } from './prisma.service';
import { withSoftDeleteFilter } from './soft-delete';

describe('withSoftDeleteFilter', () => {
  it('hides deleted rows from reads and updates', () => {
    expect(
      withSoftDeleteFilter('Task', 'findMany', { where: { userId: 'u' } }),
    ).toEqual({ where: { userId: 'u', deletedAt: null } });
    expect(withSoftDeleteFilter('NotebookEntry', 'count', undefined)).toEqual({
      where: { deletedAt: null },
    });
  });

  it('leaves real deletes, other models and explicit filters alone', () => {
    const args = { where: { userId: 'u' } };
    expect(withSoftDeleteFilter('Task', 'deleteMany', args)).toBe(args);
    expect(withSoftDeleteFilter('Area', 'findMany', args)).toBe(args);
    const explicit = { where: { deletedAt: { not: null } } };
    expect(withSoftDeleteFilter('Task', 'findMany', explicit)).toBe(explicit);
  });
});

describe('PrismaService soft delete wiring', () => {
  const service = new PrismaService();
  // An unknown select field fails validation before any connection, and the
  // error echoes the arguments the engine would have received.
  const invalid = { select: { unknownField: true } as never };
  const echoed = async (run: () => PromiseLike<unknown>) => {
    try {
      await run();
    } catch (error) {
      return (error as Error).message;
    }
    return '';
  };

  it.each([
    ['task', () => service.task.findMany(invalid)],
    ['notebookEntry', () => service.notebookEntry.findMany(invalid)],
  ])('filters %s queries made through the injected client', async (_, run) => {
    expect(await echoed(run)).toContain('deletedAt: null');
  });

  it('leaves other models alone', async () => {
    expect(await echoed(() => service.area.findMany(invalid))).not.toContain(
      'deletedAt',
    );
  });

  it('redirects $transaction to the extended client', () => {
    expect(Object.keys(service)).toEqual(
      expect.arrayContaining(['task', 'notebookEntry']),
    );
    expect(service.$transaction.name).toContain('bound');
  });
});
