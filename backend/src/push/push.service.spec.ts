import {
  DEFAULT_PUSH_TTL_SECONDS,
  isAllowedPushEndpoint,
  PushService,
  pushTtlSeconds,
} from './push.service';
import { buildPushText } from './push-messages';

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/x',
    'https://wns2-par02p.notify.windows.com/w/?token=x',
    'https://web.push.apple.com/Q',
  ])('accepts %s', (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(true);
  });

  it.each([
    'https://evil.com/',
    'http://fcm.googleapis.com/x',
    'https://fcm.googleapis.com.evil.com/x',
    'https://169.254.169.254/latest/meta-data',
    'not a url',
  ])('rejects %s (SSRF)', (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(false);
  });
});

describe('buildPushText', () => {
  it('writes in the language of the subscription', () => {
    const text = buildPushText('ko', 'shareAccessRequested', {
      name: 'Min',
      title: '선형대수',
    });
    expect(text.body).toContain('Min');
    expect(text.body).toContain('선형대수');
  });

  it('has texts in French and German', () => {
    expect(
      buildPushText('fr', 'shareAccessApproved', { title: 'T' }).title,
    ).toBe('Accès approuvé');
    expect(
      buildPushText('de', 'shareAccessApproved', { title: 'T' }).title,
    ).toBe('Zugriff genehmigt');
  });

  it('falls back to English for an unknown language', () => {
    expect(
      buildPushText('xx', 'shareAccessApproved', { title: 'T' }).title,
    ).toBe('Access approved');
  });
});

describe('PushService.notifyUserOnce', () => {
  const DAY = 24 * 60 * 60 * 1000;

  function makeService() {
    const service = new PushService({} as never);
    const notify = jest.spyOn(service, 'notifyUser').mockResolvedValue(1);
    return { service, notify };
  }

  it('sends the first notification for a key', async () => {
    const { service, notify } = makeService();
    const delivered = await service.notifyUserOnce(
      'owner',
      'notesRequested',
      { url: '/social' },
      'k1',
      DAY,
      0,
    );
    expect(delivered).toBe(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('suppresses a repeat of the same key inside the cooldown', async () => {
    const { service, notify } = makeService();
    await service.notifyUserOnce(
      'owner',
      'notesRequested',
      { url: '/social' },
      'k1',
      DAY,
      0,
    );
    const delivered = await service.notifyUserOnce(
      'owner',
      'notesRequested',
      { url: '/social' },
      'k1',
      DAY,
      DAY - 1,
    );
    expect(delivered).toBe(0);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('sends again once the cooldown has passed, and keys are independent', async () => {
    const { service, notify } = makeService();
    await service.notifyUserOnce(
      'owner',
      'notesRequested',
      { url: '/social' },
      'k1',
      DAY,
      0,
    );
    await service.notifyUserOnce(
      'owner',
      'notesRequested',
      { url: '/social' },
      'k2',
      DAY,
      10,
    );
    await service.notifyUserOnce(
      'owner',
      'notesRequested',
      { url: '/social' },
      'k1',
      DAY,
      DAY,
    );
    expect(notify).toHaveBeenCalledTimes(3);
  });
});

describe('pushTtlSeconds', () => {
  it('medication reminders expire with the reminder window (D-09)', () => {
    expect(pushTtlSeconds('medicationDue')).toBe(60 * 60);
    expect(pushTtlSeconds('medicationsDue')).toBe(60 * 60);
  });

  it('other notifications keep one day', () => {
    expect(pushTtlSeconds('deadlineSoon')).toBe(DEFAULT_PUSH_TTL_SECONDS);
    expect(DEFAULT_PUSH_TTL_SECONDS).toBe(24 * 60 * 60);
  });
});

describe('PushService.getStatus', () => {
  it('counts only the current user devices', async () => {
    const count = jest.fn().mockResolvedValue(2);
    const service = new PushService({
      pushSubscription: { count },
    } as never);
    (service as unknown as { enabled: boolean }).enabled = true;
    await expect(service.getStatus('u1')).resolves.toEqual({
      configured: true,
      devices: 2,
    });
    expect(count).toHaveBeenCalledWith({ where: { userId: 'u1' } });
  });

  it('reports not configured without touching the database', async () => {
    const count = jest.fn();
    const service = new PushService({
      pushSubscription: { count },
    } as never);
    await expect(service.getStatus('u1')).resolves.toEqual({
      configured: false,
      devices: 0,
    });
    expect(count).not.toHaveBeenCalled();
  });
});

describe('PushService muted kinds', () => {
  function makeService(muted: string[]) {
    const prisma = {
      pushSubscription: {
        findMany: jest.fn().mockResolvedValue([
          {
            endpoint: 'https://fcm.googleapis.com/x',
            p256dh: 'a',
            auth: 'b',
            lang: 'en',
            user: { mutedPushKinds: muted },
          },
        ]),
      },
      user: { findUnique: jest.fn() },
    };
    const service = new PushService(prisma as never);
    (service as unknown as { enabled: boolean }).enabled = true;
    return { service, prisma };
  }

  it('reports a muted periodic kind as handled without sending', async () => {
    const { service, prisma } = makeService(['streakRisk']);
    const delivered = await service.notifyUser('u1', 'streakRisk', {
      url: '/',
    });
    expect(delivered).toBe(1);
    // Subscriptions and muted ones come in the same query: no extra read.
    expect(prisma.pushSubscription.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.pushSubscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1' },
        include: { user: { select: { mutedPushKinds: true } } },
      }),
    );
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });

  it('never looks up mutes for kinds that cannot be muted', async () => {
    const { service, prisma } = makeService(['pushTest']);
    await service.notifyUser('u1', 'pushTest', { url: '/' });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
});
