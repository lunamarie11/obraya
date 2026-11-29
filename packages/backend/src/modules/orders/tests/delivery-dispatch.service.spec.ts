import { DeliveryDispatchService } from '../delivery-dispatch.service';
import { DeliveryOfferStatus } from '../entities/delivery-offer.entity';
import { OrderStatus } from '../entities/order.entity';
import { FleetType } from '../../users/entities/company.entity';
import { VehicleType } from '../../logistics/entities/driver.entity';

// Ver ADR-033.
const NOW = new Date('2026-11-29T15:00:00Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
// Local en Almagro; repartidores a distintas distancias.
const ORIGIN = { lat: -34.6036, lng: -58.4208 };

const order = (extra: any = {}) => ({
  id: 'o1',
  companyId: 'c1',
  status: OrderStatus.DESPACHADO,
  fleetType: FleetType.TERCERIZADA,
  assignedDriverId: null,
  assignedDeliveryId: null,
  deliveryAddress: { postalCode: '1173' },
  shippingZoneName: 'Almagro',
  shippingCost: 80000,
  totalWeightKg: 50,
  weightIncomplete: false,
  ...extra,
});
const rider = (id: string) => ({ id, vehicleType: VehicleType.CAMIONETA, zipCodes: ['1173'], areas: [] });

function setup(opts: {
  riders?: any[];
  locations?: any[];
  push?: string[];
  previousOffers?: any[];
  lastAssigned?: any[];
  config?: Record<string, string>;
  blocked?: string[];
} = {}) {
  const ord = order();
  const orderQb = {
    select: jest.fn().mockReturnThis(),
    addSelect: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    groupBy: jest.fn().mockReturnThis(),
    getRawMany: jest.fn().mockResolvedValue(opts.lastAssigned ?? []),
  };
  const orderRepo = { findOne: jest.fn().mockResolvedValue(ord), createQueryBuilder: jest.fn(() => orderQb) };
  const updateQb = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const offerRepo = {
    find: jest.fn().mockResolvedValue(opts.previousOffers ?? []),
    findOne: jest.fn().mockResolvedValue({ orderId: 'o1' }),
    insert: jest.fn().mockResolvedValue({}),
    update: jest.fn(),
    query: jest.fn().mockResolvedValue([[], 0]),
    createQueryBuilder: jest.fn(() => updateQb),
  };
  const locationRepo = { find: jest.fn().mockResolvedValue(opts.locations ?? []) };
  const companyRepo = { findOne: jest.fn().mockResolvedValue({ id: 'c1', shippingConfig: { origin: ORIGIN } }) };
  const deliveries = { findActiveAvailable: jest.fn().mockResolvedValue(opts.riders ?? []) };
  const verification = {
    orderBlockReason: jest.fn(async (id: string) => ((opts.blocked ?? []).includes(id) ? 'sin verificar' : null)),
  };
  const alerts = {
    subscribedDeliveryIds: jest.fn().mockResolvedValue(new Set(opts.push ?? [])),
    notifyOffer: jest.fn().mockResolvedValue(undefined),
    notifyNewOrder: jest.fn().mockResolvedValue(undefined),
  };
  const earnings = { quote: () => ({ earning: 80000, platformFee: 0, cashToCollect: 0 }) };
  const config = { get: (k: string) => opts.config?.[k] };
  const service = new DeliveryDispatchService(
    orderRepo as any,
    offerRepo as any,
    locationRepo as any,
    companyRepo as any,
    deliveries as any,
    verification as any,
    alerts as any,
    earnings as any,
    config as any,
  );
  return { service, orderRepo, offerRepo, alerts, updateQb, ord };
}

describe('DeliveryDispatchService', () => {
  describe('orden de prioridad', () => {
    it('primero app abierta y más cerca del local; después push; después el que hace más que no recibe', async () => {
      const { service, ord } = setup({
        riders: ['lejos', 'cerca', 'push-sin-app', 'nada-reciente', 'nada-viejo'].map(rider),
        locations: [
          { deliveryId: 'lejos', lat: -34.62, lng: -58.45, recordedAt: minutesAgo(1) }, // ~3 km
          { deliveryId: 'cerca', lat: -34.604, lng: -58.422, recordedAt: minutesAgo(2) }, // ~130 m
          { deliveryId: 'nada-reciente', lat: -34.6036, lng: -58.4208, recordedAt: minutesAgo(30) }, // vieja: no cuenta
        ],
        push: ['push-sin-app'],
        lastAssigned: [
          { deliveryId: 'nada-reciente', last: minutesAgo(10).toISOString() },
          { deliveryId: 'nada-viejo', last: minutesAgo(600).toISOString() },
        ],
      });
      const ranked = await service.rankedCandidates(ord as any, [], NOW);
      expect(ranked.map((c) => c.id)).toEqual(['cerca', 'lejos', 'push-sin-app', 'nada-viejo', 'nada-reciente']);
      expect(ranked[0].distanceMeters).toBeLessThan(200);
      expect(ranked[1].distanceMeters).toBeGreaterThan(2000);
    });

    it('solo entran los elegibles: zona, vehículo y verificación', async () => {
      const { service, ord } = setup({
        riders: [rider('ok'), { ...rider('otra-zona'), zipCodes: ['1600'] }, { ...rider('bici'), vehicleType: VehicleType.BICICLETA }, rider('sin-verificar')],
        blocked: ['sin-verificar'],
      });
      const ranked = await service.rankedCandidates(ord as any, [], NOW);
      expect(ranked.map((c) => c.id)).toEqual(['ok']);
    });
  });

  describe('cascada', () => {
    it('le ofrece al mejor, con vencimiento, y le manda el push de oferta', async () => {
      const { service, offerRepo, alerts } = setup({
        riders: [rider('a'), rider('b')],
        locations: [{ deliveryId: 'b', lat: -34.604, lng: -58.422, recordedAt: minutesAgo(1) }],
      });
      await service.offerNext('o1', [], NOW);
      expect(offerRepo.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          orderId: 'o1',
          deliveryId: 'b',
          status: DeliveryOfferStatus.PENDING,
          expiresAt: new Date(NOW.getTime() + 60_000),
        }),
      );
      expect(alerts.notifyOffer).toHaveBeenCalledWith('b', expect.objectContaining({ orderId: 'o1', seconds: 60, area: 'Almagro' }));
      expect(alerts.notifyNewOrder).not.toHaveBeenCalled();
    });

    it('no le vuelve a ofrecer a quien ya lo tuvo', async () => {
      const { service, offerRepo } = setup({
        riders: [rider('a'), rider('b')],
        previousOffers: [{ deliveryId: 'a', status: DeliveryOfferStatus.REJECTED }],
      });
      await service.offerNext('o1', [], NOW);
      expect(offerRepo.insert).toHaveBeenCalledWith(expect.objectContaining({ deliveryId: 'b' }));
    });

    it('si ya hay una oferta vigente no crea otra', async () => {
      const { service, offerRepo } = setup({
        riders: [rider('a')],
        previousOffers: [{ deliveryId: 'x', status: DeliveryOfferStatus.PENDING }],
      });
      await service.offerNext('o1', [], NOW);
      expect(offerRepo.insert).not.toHaveBeenCalled();
    });

    it('sin nadie a quien ofrecer: avisa a todos los elegibles (modo anterior)', async () => {
      const { service, offerRepo, alerts } = setup({
        riders: [rider('a')],
        previousOffers: [{ deliveryId: 'a', status: DeliveryOfferStatus.EXPIRED }],
      });
      await service.offerNext('o1', [], NOW);
      expect(offerRepo.insert).not.toHaveBeenCalled();
      expect(alerts.notifyNewOrder).toHaveBeenCalledWith(['a'], expect.objectContaining({ orderId: 'o1' }));
    });

    it('después del máximo de ofertas pasa a avisar a todos', async () => {
      const previous = ['a', 'b'].map((d) => ({ deliveryId: d, status: DeliveryOfferStatus.EXPIRED }));
      const { service, offerRepo, alerts } = setup({
        riders: [rider('a'), rider('b'), rider('c')],
        previousOffers: previous,
        config: { AUTO_ASSIGN_MAX_OFFERS: '2' },
      });
      await service.offerNext('o1', [], NOW);
      expect(offerRepo.insert).not.toHaveBeenCalled();
      expect(alerts.notifyNewOrder).toHaveBeenCalledWith(['a', 'b', 'c'], expect.anything());
    });

    it('desactivado por config: avisa a todos sin ofertas', async () => {
      const { service, offerRepo, alerts, ord } = setup({ riders: [rider('a')], config: { AUTO_ASSIGN_ENABLED: 'false' } });
      await service.dispatch(ord as any);
      expect(offerRepo.insert).not.toHaveBeenCalled();
      expect(alerts.notifyNewOrder).toHaveBeenCalled();
    });

    it('pedido ya tomado o de flota propia: no hace nada', async () => {
      const { service, offerRepo, alerts } = setup({ riders: [rider('a')] });
      await service.dispatch(order({ assignedDeliveryId: 'x' }) as any);
      await service.dispatch(order({ fleetType: FleetType.PROPIA }) as any);
      expect(offerRepo.insert).not.toHaveBeenCalled();
      expect(alerts.notifyNewOrder).not.toHaveBeenCalled();
    });
  });

  describe('respuestas y vencimientos', () => {
    it('vencida: la marca y se la ofrece al siguiente', async () => {
      const { service, offerRepo } = setup({ riders: [rider('b')], previousOffers: [{ deliveryId: 'a', status: DeliveryOfferStatus.EXPIRED }] });
      offerRepo.query.mockResolvedValueOnce([[{ order_id: 'o1' }], 1]);
      const n = await service.sweepExpired(NOW);
      expect(n).toBe(1);
      expect(offerRepo.query.mock.calls[0][0]).toContain(`"status" = 'pending' AND "expires_at" <= $1`);
      expect(offerRepo.insert).toHaveBeenCalledWith(expect.objectContaining({ deliveryId: 'b' }));
    });

    it('rechazo: pasa al siguiente', async () => {
      const { service, offerRepo } = setup({ riders: [rider('b')], previousOffers: [{ deliveryId: 'a', status: DeliveryOfferStatus.REJECTED }] });
      expect(await service.reject('of-1', 'a', NOW)).toBe(true);
      expect(offerRepo.insert).toHaveBeenCalledWith(expect.objectContaining({ deliveryId: 'b' }));
    });

    it('aceptar una oferta vencida o ajena no hace nada', async () => {
      const { service, updateQb } = setup();
      updateQb.execute.mockResolvedValueOnce({ affected: 0 });
      expect(await service.markAccepted('of-1', 'd1', NOW)).toBeNull();
      // La condición incluye que siga pendiente, sea suya y no haya vencido.
      expect(updateQb.where.mock.calls[0][0]).toContain('status = :pending AND expires_at > :now');
      expect(updateQb.where.mock.calls[0][0]).toContain('delivery_id = :deliveryId');
    });
  });
});
