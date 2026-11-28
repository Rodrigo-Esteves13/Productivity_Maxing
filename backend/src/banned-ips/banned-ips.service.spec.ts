import { ConflictException, NotFoundException } from '@nestjs/common';
import { BannedIpsService } from './banned-ips.service';
import { BAN_DURATION_MS, BAN_DURATIONS } from './banned-ips.constants';
import { MS_PER_DAY, MS_PER_HOUR } from '../common/time.constants';
import type { PrismaService } from '../prisma/prisma.service';
import type { CreateBannedIpDto } from './dto/create-banned-ip.dto';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const later = (ms: number) => new Date(NOW.getTime() + ms);

function setup(initial: { ip: string; expiresAt?: Date | null }[] = []) {
  const bannedIp = {
    findMany: jest.fn().mockResolvedValue(initial),
    findUnique: jest.fn().mockResolvedValue(null),
    create: jest.fn().mockResolvedValue({ id: 'b1', expiresAt: null }),
    update: jest.fn().mockResolvedValue({ id: 'b1', expiresAt: null }),
    delete: jest.fn().mockResolvedValue(undefined),
  };
  const service = new BannedIpsService({
    bannedIp,
  } as unknown as PrismaService);
  return { service, bannedIp };
}

const dtoFor = (ip: string, reason?: string) =>
  ({ ip, reason }) as unknown as CreateBannedIpDto;

describe('BannedIpsService', () => {
  it('cache starts empty before onModuleInit', () => {
    const { service } = setup([{ ip: '1.1.1.1' }]);
    expect(service.isBanned('1.1.1.1')).toBe(false);
  });

  it('onModuleInit loads banned ips from the DB', async () => {
    const { service, bannedIp } = setup([{ ip: '1.1.1.1' }, { ip: '2.2.2.2' }]);
    await service.onModuleInit();
    expect(bannedIp.findMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { expiresAt: null },
          { expiresAt: { gt: expect.any(Date) as Date } },
        ],
      },
      select: { ip: true, expiresAt: true },
    });
    expect(service.isBanned('1.1.1.1')).toBe(true);
    expect(service.isBanned('2.2.2.2')).toBe(true);
    expect(service.isBanned('3.3.3.3')).toBe(false);
  });

  it('onModuleInit replaces a stale cache (invalidation on reload)', async () => {
    const { service, bannedIp } = setup([{ ip: '1.1.1.1' }]);
    await service.onModuleInit();
    bannedIp.findMany.mockResolvedValue([{ ip: '9.9.9.9' }]);
    await service.onModuleInit();
    expect(service.isBanned('1.1.1.1')).toBe(false);
    expect(service.isBanned('9.9.9.9')).toBe(true);
  });

  it('ban stores the admin id and blocks immediately', async () => {
    const { service, bannedIp } = setup();
    bannedIp.create.mockResolvedValue({
      id: 'b1',
      ip: '4.4.4.4',
      expiresAt: null,
    });
    const row = await service.ban('admin1', dtoFor('4.4.4.4', 'abuse'));
    expect(bannedIp.create).toHaveBeenCalledWith({
      data: {
        ip: '4.4.4.4',
        reason: 'abuse',
        bannedByUserId: 'admin1',
        expiresAt: null,
      },
    });
    expect(row).toEqual({
      id: 'b1',
      ip: '4.4.4.4',
      expiresAt: null,
      isExpired: false,
    });
    expect(service.isBanned('4.4.4.4')).toBe(true);
  });

  it('ban of an already banned ip: Conflict, no create, cache untouched', async () => {
    const { service, bannedIp } = setup();
    bannedIp.findUnique.mockResolvedValue({ id: 'b1', ip: '4.4.4.4' });
    await expect(
      service.ban('admin1', dtoFor('4.4.4.4')),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(bannedIp.create).not.toHaveBeenCalled();
    expect(service.isBanned('4.4.4.4')).toBe(false);
  });

  it('failed create does not poison the cache', async () => {
    const { service, bannedIp } = setup();
    bannedIp.create.mockRejectedValue(new Error('db down'));
    await expect(service.ban('admin1', dtoFor('5.5.5.5'))).rejects.toThrow(
      'db down',
    );
    expect(service.isBanned('5.5.5.5')).toBe(false);
  });

  it('unban removes from DB and cache', async () => {
    const { service, bannedIp } = setup();
    await service.ban('admin1', dtoFor('6.6.6.6'));
    bannedIp.findUnique.mockResolvedValue({ id: 'b1', ip: '6.6.6.6' });
    await expect(service.unban('b1')).resolves.toEqual({ unbanned: '6.6.6.6' });
    expect(bannedIp.delete).toHaveBeenCalledWith({ where: { id: 'b1' } });
    expect(service.isBanned('6.6.6.6')).toBe(false);
  });

  it('unban unknown id: NotFound, no delete', async () => {
    const { service, bannedIp } = setup();
    await expect(service.unban('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(bannedIp.delete).not.toHaveBeenCalled();
  });

  it('unban keeps other banned ips', async () => {
    const { service, bannedIp } = setup([{ ip: '1.1.1.1' }, { ip: '2.2.2.2' }]);
    await service.onModuleInit();
    bannedIp.findUnique.mockResolvedValue({ id: 'b1', ip: '1.1.1.1' });
    await service.unban('b1');
    expect(service.isBanned('2.2.2.2')).toBe(true);
  });

  it('failed delete keeps the ip blocked', async () => {
    const { service, bannedIp } = setup([{ ip: '1.1.1.1' }]);
    await service.onModuleInit();
    bannedIp.findUnique.mockResolvedValue({ id: 'b1', ip: '1.1.1.1' });
    bannedIp.delete.mockRejectedValue(new Error('db down'));
    await expect(service.unban('b1')).rejects.toThrow('db down');
    expect(service.isBanned('1.1.1.1')).toBe(true);
  });

  it('findAll orders newest first and exposes only safe banner fields', async () => {
    const { service, bannedIp } = setup();
    await service.findAll();
    expect(bannedIp.findMany).toHaveBeenCalledWith({
      orderBy: { createdAt: 'desc' },
      include: { bannedBy: { select: { id: true, name: true, email: true } } },
    });
  });
});

describe('BannedIpsService expiry', () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  it.each(BAN_DURATIONS)('%s sets the matching expiry', async (duration) => {
    const { service, bannedIp } = setup();
    await service.ban('admin1', { ip: '1.1.1.1', duration });
    const ms = BAN_DURATION_MS[duration];
    const [{ data }] = bannedIp.create.mock.calls[0] as [
      { data: { expiresAt: Date | null } },
    ];
    expect(data.expiresAt).toEqual(ms === null ? null : later(ms));
  });

  it('a temporary ban stops blocking exactly at its expiry', async () => {
    const { service } = setup();
    await service.ban('admin1', { ip: '1.1.1.1', duration: 'ONE_HOUR' });
    jest.setSystemTime(later(MS_PER_HOUR - 1));
    expect(service.isBanned('1.1.1.1')).toBe(true);
    jest.setSystemTime(later(MS_PER_HOUR));
    expect(service.isBanned('1.1.1.1')).toBe(false);
  });

  it('a ban loaded at startup expires too, a permanent one does not', async () => {
    const { service } = setup([
      { ip: '1.1.1.1', expiresAt: later(MS_PER_HOUR) },
      { ip: '2.2.2.2', expiresAt: null },
    ]);
    await service.onModuleInit();
    expect(service.isBanned('1.1.1.1')).toBe(true);
    jest.setSystemTime(later(365 * MS_PER_DAY));
    expect(service.isBanned('1.1.1.1')).toBe(false);
    expect(service.isBanned('2.2.2.2')).toBe(true);
  });

  it('re-banning an expired ip updates the row and blocks again', async () => {
    const { service, bannedIp } = setup();
    bannedIp.findUnique.mockResolvedValue({
      id: 'old',
      ip: '1.1.1.1',
      expiresAt: later(-1),
    });
    await service.ban('admin2', { ip: '1.1.1.1' });
    expect(bannedIp.create).not.toHaveBeenCalled();
    expect(bannedIp.update).toHaveBeenCalledWith({
      where: { id: 'old' },
      data: {
        reason: null,
        bannedByUserId: 'admin2',
        expiresAt: null,
        createdAt: NOW,
      },
    });
    expect(service.isBanned('1.1.1.1')).toBe(true);
  });

  it('an ip with a running temporary ban cannot be banned again', async () => {
    const { service, bannedIp } = setup();
    bannedIp.findUnique.mockResolvedValue({
      id: 'b1',
      ip: '1.1.1.1',
      expiresAt: later(1),
    });
    await expect(
      service.ban('admin1', { ip: '1.1.1.1' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(bannedIp.update).not.toHaveBeenCalled();
  });

  it('list flags expired bans', async () => {
    const { service } = setup([
      { ip: '1.1.1.1', expiresAt: later(-1) },
      { ip: '2.2.2.2', expiresAt: later(1) },
      { ip: '3.3.3.3', expiresAt: null },
    ]);
    const rows = await service.findAll();
    expect(rows.map((r) => r.isExpired)).toEqual([true, false, false]);
  });
});
