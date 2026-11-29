import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DeliveryEarningsService, startOfWeek } from '../delivery-earnings.service';
import { DeliveryLedgerEntryType } from '../entities/delivery-ledger-entry.entity';
import { PaymentMethod } from '../../orders/entities/order.entity';

// Ver ADR-029.
function makeService(feePercent?: string, balance = 0, deliveryExists = true) {
  const insertQb = {
    insert: jest.fn().mockReturnThis(),
    into: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    orIgnore: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({}),
  };
  const sumQb = {
    select: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    getRawOne: jest.fn().mockResolvedValue({ balance: String(balance) }),
  };
  const manager: any = {
    createQueryBuilder: jest.fn((entity?: unknown) => (entity ? sumQb : insertQb)),
    findOne: jest.fn().mockResolvedValue(deliveryExists ? { id: 'del-1' } : null),
    create: jest.fn((_e, data) => ({ id: 'entry-1', createdAt: new Date('2026-11-29T12:00:00Z'), ...data })),
    save: jest.fn(async (e) => e),
  };
  const dataSource: any = { manager, transaction: jest.fn(async (cb) => cb(manager)) };
  const config: any = { get: () => feePercent };
  const service = new DeliveryEarningsService({} as any, {} as any, dataSource, config);
  return { service, manager, insertQb };
}

const order = (over: Record<string, unknown> = {}) =>
  ({
    id: 'order-1',
    orderNumber: 'OBY-1',
    shippingCost: '80000', // bigint llega como string de Postgres
    totalAmount: '1880000',
    paymentMethod: PaymentMethod.TRANSFERENCIA,
    ...over,
  }) as any;

describe('DeliveryEarningsService', () => {
  describe('quote', () => {
    it('sin comisión configurada el repartidor se lleva el envío entero', () => {
      expect(makeService().service.quote(order())).toEqual({ earning: 80000, platformFee: 0, cashToCollect: 0 });
    });

    it('descuenta la comisión de ObraYa sobre el envío', () => {
      expect(makeService('15').service.quote(order())).toEqual({ earning: 68000, platformFee: 12000, cashToCollect: 0 });
    });

    it('en efectivo el repartidor cobra el total del pedido', () => {
      const q = makeService().service.quote(order({ paymentMethod: PaymentMethod.EFECTIVO }));
      expect(q.cashToCollect).toBe(1880000);
    });

    it('ignora porcentajes inválidos o fuera de rango', () => {
      expect(makeService('abc').service.platformFeePercent()).toBe(0);
      expect(makeService('-5').service.platformFeePercent()).toBe(0);
      expect(makeService('150').service.platformFeePercent()).toBe(100);
    });
  });

  describe('recordDelivered', () => {
    it('anota la ganancia y el efectivo cobrado, sin duplicar si se repite', async () => {
      const { service, manager, insertQb } = makeService();
      await service.recordDelivered(manager, order({ paymentMethod: PaymentMethod.EFECTIVO }), 'del-1');
      expect(insertQb.values).toHaveBeenCalledWith([
        expect.objectContaining({ deliveryId: 'del-1', orderId: 'order-1', type: DeliveryLedgerEntryType.EARNING, amount: 80000 }),
        expect.objectContaining({ type: DeliveryLedgerEntryType.CASH_COLLECTED, amount: -1880000 }),
      ]);
      expect(insertQb.orIgnore).toHaveBeenCalled();
    });

    it('envío gratis y sin efectivo: no anota nada', async () => {
      const { service, manager, insertQb } = makeService();
      await service.recordDelivered(manager, order({ shippingCost: 0 }), 'del-1');
      expect(insertQb.execute).not.toHaveBeenCalled();
    });
  });

  describe('registerSettlement', () => {
    it('pago al repartidor: resta del saldo y guarda quién lo registró', async () => {
      const { service, manager } = makeService(undefined, 150000);
      const res = await service.registerSettlement('del-1', { kind: 'payout', amount: 100000, reference: 'TRF-1' }, 'admin@obraya.com.ar');
      expect(manager.create).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ type: DeliveryLedgerEntryType.PAYOUT, amount: -100000, reference: 'TRF-1', createdBy: 'admin@obraya.com.ar' }),
      );
      expect(res.balance).toBe(50000);
    });

    it('no deja pagar más que el saldo a favor', async () => {
      const { service } = makeService(undefined, 50000);
      await expect(service.registerSettlement('del-1', { kind: 'payout', amount: 60000 }, 'a')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('depósito de efectivo: suma al saldo, sin pasarse de lo que debe', async () => {
      const { service } = makeService(undefined, -1800000);
      const ok = await service.registerSettlement('del-1', { kind: 'cash_deposit', amount: 1800000 }, 'a');
      expect(ok.balance).toBe(0);
      await expect(
        makeService(undefined, -1000).service.registerSettlement('del-1', { kind: 'cash_deposit', amount: 2000 }, 'a'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('ajuste: acepta signo negativo pero exige motivo', async () => {
      const { service } = makeService(undefined, 0);
      await expect(service.registerSettlement('del-1', { kind: 'adjustment', amount: -500 }, 'a')).rejects.toBeInstanceOf(BadRequestException);
      const res = await service.registerSettlement('del-1', { kind: 'adjustment', amount: -500, description: 'Bolsa rota' }, 'a');
      expect(res.balance).toBe(-500);
    });

    it('rechaza monto 0, negativos en pagos y repartidores inexistentes', async () => {
      const { service } = makeService(undefined, 100000);
      await expect(service.registerSettlement('del-1', { kind: 'payout', amount: 0 }, 'a')).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.registerSettlement('del-1', { kind: 'payout', amount: -10 }, 'a')).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        makeService(undefined, 0, false).service.registerSettlement('x', { kind: 'payout', amount: 1 }, 'a'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('la semana arranca el lunes 00:00 de Argentina', () => {
    // Domingo 29/11/2026 15:00 AR → lunes 23/11 00:00 AR = 03:00 UTC.
    expect(startOfWeek(new Date('2026-11-29T18:00:00Z')).toISOString()).toBe('2026-11-23T03:00:00.000Z');
    // Lunes 30/11 01:00 AR (04:00 UTC) ya es la semana nueva.
    expect(startOfWeek(new Date('2026-11-30T04:00:00Z')).toISOString()).toBe('2026-11-30T03:00:00.000Z');
  });
});
