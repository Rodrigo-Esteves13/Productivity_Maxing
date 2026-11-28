import { BadRequestException, NotFoundException } from '@nestjs/common';
import { FinanceEntryKind, FinanceFrequency } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FinanceRestoreService } from './finance-restore.service';
import { FinanceService } from './finance.service';
import {
  BulkDeleteFinanceEntriesDto,
  RestoreFinanceEntriesDto,
} from './dto/finance.dto';
import {
  MAX_FINANCE_BULK_ENTRIES,
  MAX_FINANCE_ENTRIES_PER_USER,
} from './finance.constants';
import type { FinancePricesService } from './finance-prices.service';
import type { PrismaService } from '../prisma/prisma.service';

const ID = '6f1c0a1e-0000-4000-8000-000000000001';
const PAYMENT = '6f1c0a1e-0000-4000-8000-000000000002';
const day = (key: string) => new Date(`${key}T00:00:00Z`);

const setup = () => {
  const tx = {
    financeEntry: {
      findMany: jest.fn().mockResolvedValue([]),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 'new' }),
      updateMany: jest.fn(),
    },
    financeAccount: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({ id: 'acc-new' }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    financeHolding: {
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: jest.fn(),
    },
    financeOwedPayment: { updateMany: jest.fn() },
  };
  const prisma = {
    $transaction: jest.fn(<T>(run: (client: typeof tx) => Promise<T>) =>
      run(tx),
    ),
  } as unknown as PrismaService;
  return {
    tx,
    restore: new FinanceRestoreService(prisma),
    finance: new FinanceService(prisma, {} as FinancePricesService),
  };
};

const entry = {
  clientRequestId: ID,
  kind: FinanceEntryKind.INCOME,
  amountCents: 1000,
  category: 'OTHER',
  date: '2026-11-20',
};

describe('FinanceRestoreService', () => {
  it('deletes only your entries and returns what restore needs', async () => {
    const { tx, restore } = setup();
    tx.financeEntry.findMany.mockResolvedValue([
      {
        id: ID,
        kind: FinanceEntryKind.EXPENSE,
        amountCents: 500,
        category: 'FOOD',
        note: null,
        date: day('2026-11-02'),
        recurring: false,
        frequency: null,
        payDayRule: null,
        payDay: null,
        endDate: null,
        accountId: 'acc',
        skipFirstOccurrences: 0,
        paidInArrearsMonths: 0,
        withheldCents: null,
        isOwed: false,
        debtorName: null,
        expectedDate: null,
        latePaymentRiskPct: null,
        interestRatePct: null,
        interestKind: null,
        receivedAt: null,
        owedPayments: [{ id: PAYMENT }],
        owedPaymentIncome: null,
      },
    ]);
    const result = await restore.deleteEntries('me', [ID, 'foreign']);
    const where = { id: { in: [ID, 'foreign'] }, userId: 'me' };
    expect(tx.financeEntry.deleteMany).toHaveBeenCalledWith({ where });
    expect(result.entries[0]).toMatchObject({
      clientRequestId: ID,
      date: '2026-11-02',
      accountId: 'acc',
      debtPaymentIds: [PAYMENT],
      incomePaymentId: null,
    });
  });

  it('is a 404 when none of the ids is yours', async () => {
    const { tx, restore } = setup();
    await expect(restore.deleteEntries('me', [ID])).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(tx.financeEntry.deleteMany).not.toHaveBeenCalled();
  });

  it('relinks only your unlinked payments and drops a foreign account', async () => {
    const { tx, restore } = setup();
    await restore.restoreEntries('me', [
      {
        ...entry,
        accountId: 'foreign',
        debtPaymentIds: [PAYMENT],
        incomePaymentId: PAYMENT,
      },
    ]);
    const [[args]] = tx.financeEntry.create.mock.calls as [
      [{ data: Record<string, unknown> }],
    ];
    expect(args.data).toMatchObject({ userId: 'me', accountId: null });
    expect(tx.financeOwedPayment.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [PAYMENT] }, userId: 'me', entryId: null },
      data: { entryId: 'new' },
    });
    expect(tx.financeOwedPayment.updateMany).toHaveBeenCalledWith({
      where: { id: PAYMENT, userId: 'me', incomeEntryId: null },
      data: { incomeEntryId: 'new' },
    });
  });

  it('does not create the same entry twice', async () => {
    const { tx, restore } = setup();
    tx.financeEntry.findMany.mockResolvedValue([{ clientRequestId: ID }]);
    await expect(restore.restoreEntries('me', [entry])).resolves.toEqual({
      restored: 0,
    });
    expect(tx.financeEntry.create).not.toHaveBeenCalled();
  });

  it('accepts a debt received after its expected date', async () => {
    const { tx, restore } = setup();
    await restore.restoreEntries('me', [
      {
        ...entry,
        isOwed: true,
        expectedDate: '2026-10-01',
        receivedAt: '2026-11-20',
      },
    ]);
    expect(tx.financeEntry.create).toHaveBeenCalled();
  });

  it('keeps the recurrence and respects the entry limit', async () => {
    const { tx, restore } = setup();
    await restore.restoreEntries('me', [
      { ...entry, frequency: FinanceFrequency.WEEKLY },
    ]);
    const [[args]] = tx.financeEntry.create.mock.calls as [
      [{ data: Record<string, unknown> }],
    ];
    expect(args.data).toMatchObject({
      frequency: FinanceFrequency.WEEKLY,
      recurring: true,
    });
    tx.financeEntry.count.mockResolvedValue(MAX_FINANCE_ENTRIES_PER_USER);
    await expect(restore.restoreEntries('me', [entry])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('removing an account returns the linked ids, scoped by owner', async () => {
    const { tx, finance } = setup();
    tx.financeEntry.findMany.mockResolvedValue([{ id: 'e1' }]);
    tx.financeHolding.findMany.mockResolvedValue([{ id: 'h1' }]);
    await expect(finance.removeAccount('me', 'acc')).resolves.toEqual({
      entryIds: ['e1'],
      holdingIds: ['h1'],
    });
    expect(tx.financeEntry.findMany).toHaveBeenCalledWith({
      where: { userId: 'me', accountId: 'acc' },
      select: { id: true },
    });
    tx.financeAccount.deleteMany.mockResolvedValue({ count: 0 });
    await expect(finance.removeAccount('me', 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('restores an account once and relinks only your unlinked rows', async () => {
    const { tx, restore } = setup();
    const dto = {
      clientRequestId: ID,
      name: 'Bank',
      type: 'BANK' as const,
      entryIds: ['e1'],
      holdingIds: ['h1'],
    };
    await restore.restoreAccount('me', dto);
    expect(tx.financeEntry.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['e1'] }, userId: 'me', accountId: null },
      data: { accountId: 'acc-new' },
    });
    expect(tx.financeHolding.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['h1'] }, userId: 'me', accountId: null },
      data: { accountId: 'acc-new' },
    });
    tx.financeAccount.findFirst.mockResolvedValue({ id: 'acc-new' });
    await restore.restoreAccount('me', dto);
    expect(tx.financeAccount.create).toHaveBeenCalledTimes(1);
  });
});

describe('bulk finance DTOs', () => {
  const errorsOf = <T extends object>(cls: new () => T, body: object) =>
    validate(plainToInstance(cls, body), {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

  it('limits the bulk delete and wants unique uuids', async () => {
    const tooMany = Array.from(
      { length: MAX_FINANCE_BULK_ENTRIES + 1 },
      (_, i) => `6f1c0a1e-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    for (const ids of [[], ['x'], [ID, ID], tooMany]) {
      expect(
        await errorsOf(BulkDeleteFinanceEntriesDto, { ids }),
      ).not.toHaveLength(0);
    }
    expect(
      await errorsOf(BulkDeleteFinanceEntriesDto, { ids: [ID] }),
    ).toHaveLength(0);
  });

  it('refuses extra fields such as userId inside a restored entry', async () => {
    expect(
      await errorsOf(RestoreFinanceEntriesDto, { entries: [entry] }),
    ).toHaveLength(0);
    expect(
      await errorsOf(RestoreFinanceEntriesDto, {
        entries: [{ ...entry, userId: 'other' }],
      }),
    ).not.toHaveLength(0);
  });
});
