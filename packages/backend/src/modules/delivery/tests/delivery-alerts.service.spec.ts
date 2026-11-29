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

function setup({ vapid = true, subs = [] as any[], emailable = [] as any[], natives = [] as any[] } = {}) {
  const subscriptionRepo = {
    find: jest.fn(async () => subs),
    findOne: jest.fn(async () => null),
    create: jest.fn((x) => x),
    save: jest.fn(async (x) => x),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(async () => subs.length),
  };
  // ADR-034: la consulta de tokens nativos filtra por expoPushToken.
  const deliveryRepo = {
    find: jest.fn(async (q: any) => (q?.where?.expoPushToken ? natives : emailable)),
    update: jest.fn(),
  };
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
  const realFetch = global.fetch;
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn() as any;
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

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
    const emailQuery = deliveryRepo.find.mock.calls.map((c: any) => c[0]).find((q: any) => !q.where.expoPushToken);
    const where = emailQuery.where;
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

  describe('app nativa (ADR-034)', () => {
    const TOKEN = 'ExponentPushToken[abcdefghij1234567890]';

    it('valida el formato del token y lo saca de otra cuenta del mismo celular', async () => {
      const { service, deliveryRepo } = setup();
      await expect(service.setNativeToken('d1', 'https://evil.com')).rejects.toBeInstanceOf(BadRequestException);
      await service.setNativeToken('d1', TOKEN);
      expect(deliveryRepo.update).toHaveBeenCalledWith({ expoPushToken: TOKEN }, { expoPushToken: null });
      expect(deliveryRepo.update).toHaveBeenCalledWith('d1', { expoPushToken: TOKEN });
    });

    it('pedido nuevo: se manda por Expo Push y no hace falta mail', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ data: [{ status: 'ok' }] }) });
      const { service, email } = setup({ natives: [{ id: 'd1', expoPushToken: TOKEN }], emailable: [{ id: 'd1', email: 'a@b.c', firstName: 'Ana' }] });
      await service.notifyNewOrder(['d1'], ALERT, NOW);
      const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
      expect(url).toBe('https://exp.host/--/api/v2/push/send');
      expect(JSON.parse(init.body)[0]).toEqual(
        expect.objectContaining({ to: TOKEN, title: 'Nuevo pedido en Almagro', channelId: 'orders', priority: 'high' }),
      );
      expect(email.sendDeliveryNewOrderEmail).not.toHaveBeenCalled();
    });

    it('si Expo dice que el celular ya no está registrado, borra el token y cae al mail', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({
        ok: true,
        json: async () => ({ data: [{ status: 'error', details: { error: 'DeviceNotRegistered' } }] }),
      });
      const { service, deliveryRepo, email } = setup({
        natives: [{ id: 'd1', expoPushToken: TOKEN }],
        emailable: [{ id: 'd1', email: 'a@b.c', firstName: 'Ana' }],
      });
      await service.notifyNewOrder(['d1'], ALERT, NOW);
      expect(deliveryRepo.update).toHaveBeenCalledWith('d1', { expoPushToken: null });
      expect(email.sendDeliveryNewOrderEmail).toHaveBeenCalled();
    });

    it('oferta: llega por el canal de ofertas aunque no haya claves VAPID', async () => {
      (global.fetch as jest.Mock).mockResolvedValue({ ok: true, json: async () => ({ data: [{ status: 'ok' }] }) });
      const { service } = setup({ vapid: false, natives: [{ id: 'd1', expoPushToken: TOKEN }] });
      await service.notifyOffer('d1', { ...ALERT, seconds: 60 });
      const msg = JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body)[0];
      expect(msg).toEqual(expect.objectContaining({ channelId: 'offers', title: 'Te ofrecemos un pedido en Almagro' }));
    });
  });
});
