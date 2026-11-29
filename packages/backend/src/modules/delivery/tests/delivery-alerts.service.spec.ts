import { BadRequestException } from '@nestjs/common';
import * as webpush from 'web-push';
import { DeliveryAlertsService } from '../delivery-alerts.service';

jest.mock('web-push', () => ({
  setVapidDetails: jest.fn(),
  sendNotification: jest.fn(),
}));
const sendNotification = webpush.sendNotification as jest.Mock;

// Ver ADR-031.
const NOW = new Date('2026-11-29T15:00:00Z');
const ALERT = { orderId: 'o1', area: 'Almagro', earning: 80000, weightLabel: '100 kg' };
const sub = (id: string, deliveryId: string) => ({ id, deliveryId, endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, p256dh: 'k', auth: 'a' });

function setup({ vapid = true, subs = [] as any[], emailable = [] as any[] } = {}) {
  const subscriptionRepo = {
    find: jest.fn(async () => subs),
    findOne: jest.fn(async () => null),
    create: jest.fn((x) => x),
    save: jest.fn(async (x) => x),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(async () => subs.length),
  };
  const deliveryRepo = { find: jest.fn(async () => emailable), update: jest.fn() };
  const email = { sendDeliveryNewOrderEmail: jest.fn().mockResolvedValue(undefined) };
  const config = {
    get: (k: string) =>
      vapid && k === 'VAPID_PUBLIC_KEY' ? 'pub' : vapid && k === 'VAPID_PRIVATE_KEY' ? 'priv' : undefined,
  };
  const service = new DeliveryAlertsService(subscriptionRepo as any, deliveryRepo as any, email as any, config as any);
  service.onModuleInit();
  return { service, subscriptionRepo, deliveryRepo, email };
}

describe('DeliveryAlertsService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('manda el push con barrio, ganancia y peso, sin la dirección', async () => {
    sendNotification.mockResolvedValue({});
    const { service, email } = setup({ subs: [sub('s1', 'd1')] });
    await service.notifyNewOrder(['d1'], ALERT, NOW);
    const payload = JSON.parse(sendNotification.mock.calls[0][1]);
    expect(payload).toEqual({
      title: 'Nuevo pedido en Almagro',
      body: 'Ganás $800 · 100 kg. Tocá para verlo.',
      url: '/delivery/orders',
      tag: 'order-o1',
    });
    expect(email.sendDeliveryNewOrderEmail).not.toHaveBeenCalled();
  });

  it('borra la suscripción si el navegador la dio de baja (410) y cae al mail', async () => {
    sendNotification.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }));
    const { service, subscriptionRepo, email, deliveryRepo } = setup({
      subs: [sub('s1', 'd1')],
      emailable: [{ id: 'd1', email: 'ana@test.com', firstName: 'Ana' }],
    });
    await service.notifyNewOrder(['d1'], ALERT, NOW);
    expect(subscriptionRepo.delete).toHaveBeenCalledWith('s1');
    expect(deliveryRepo.update).toHaveBeenCalledWith('d1', { lastOrderAlertEmailAt: NOW });
    expect(email.sendDeliveryNewOrderEmail).toHaveBeenCalledWith('ana@test.com', 'Ana', {
      area: 'Almagro',
      earning: '$800',
      weightLabel: '100 kg',
    });
  });

  it('mail solo a quien no recibió push y respetando el cooldown (lo filtra la consulta)', async () => {
    sendNotification.mockResolvedValue({});
    const { service, deliveryRepo } = setup({ subs: [sub('s1', 'con-push')], emailable: [] });
    await service.notifyNewOrder(['con-push', 'sin-push'], ALERT, NOW);
    const where = (deliveryRepo.find.mock.calls[0] as any)[0].where;
    expect(where.id.value).toEqual(['sin-push']);
    // Cooldown: solo los que no recibieron mail en los últimos 15 minutos.
    expect(JSON.stringify(where.lastOrderAlertEmailAt)).toContain('2026-11-29T14:45:00.000Z');
  });

  it('sin claves VAPID no intenta push y avisa por mail', async () => {
    const { service, email } = setup({
      vapid: false,
      subs: [sub('s1', 'd1')],
      emailable: [{ id: 'd1', email: 'ana@test.com', firstName: 'Ana' }],
    });
    await service.notifyNewOrder(['d1'], ALERT, NOW);
    expect(sendNotification).not.toHaveBeenCalled();
    expect(email.sendDeliveryNewOrderEmail).toHaveBeenCalled();
    expect(service.getPublicKey()).toBeNull();
  });

  it('nunca tira errores hacia afuera', async () => {
    const { service, subscriptionRepo } = setup();
    subscriptionRepo.find.mockRejectedValueOnce(new Error('db caída'));
    await expect(service.notifyNewOrder(['d1'], ALERT, NOW)).resolves.toBeUndefined();
  });

  it('solo acepta suscripciones a servicios push por HTTPS', async () => {
    const { service, subscriptionRepo } = setup();
    await expect(
      service.subscribe('d1', { endpoint: 'http://169.254.169.254/latest', keys: { p256dh: 'k', auth: 'a' } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.subscribe('d1', { endpoint: 'no es url', keys: { p256dh: 'k', auth: 'a' } })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.subscribe('d1', { endpoint: 'https://googleapis.com.evil.com/x', keys: { p256dh: 'k', auth: 'a' } }),
    ).rejects.toBeInstanceOf(BadRequestException);
    for (const ok of ['https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/x', 'https://wns2-par02p.notify.windows.com/x']) {
      await expect(service.subscribe('d1', { endpoint: ok, keys: { p256dh: 'k', auth: 'a' } })).resolves.toBeUndefined();
    }
    await service.subscribe('d1', { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'k', auth: 'a' } }, 'Chrome');
    expect(subscriptionRepo.save).toHaveBeenCalledWith(expect.objectContaining({ deliveryId: 'd1', userAgent: 'Chrome' }));
  });
});
