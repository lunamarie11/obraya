import { GooglePlacesService } from '../../geo/google-places.service';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { OrdersService } from '../orders.service';
import { Order, OrderStatus } from '../entities/order.entity';
import { OrderItem } from '../entities/order-item.entity';
import { OrderMessage, MessageSender } from '../entities/order-message.entity';
import { StockService } from '../../stock/stock.service';
import { PaymentsService } from '../../payments/payments.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { EmailService } from '../../email/email.service';
import { BuyersService } from '../../buyers/buyers.service';
import { AfipService } from '../../afip/afip.service';
import { DriversService } from '../../logistics/drivers.service';
import { GoogleMapsService } from '../../logistics/google-maps.service';
import { LogisticsService } from '../../logistics/logistics.service';
import { Company, FleetType } from '../../users/entities/company.entity';
import { Product } from '../../products/entities/product.entity';
import { PricesService } from '../../prices/prices.service';
import { DeliveriesService } from '../../delivery/deliveries.service';
import { DeliveryEarningsService } from '../../delivery/delivery-earnings.service';
import { DeliveryVerificationService } from '../../delivery/delivery-verification.service';
import { DeliveryAlertsService } from '../../delivery/delivery-alerts.service';
import { PrivateStorageService } from '../../delivery/private-storage.service';
import { DeliveryDispatchService } from '../delivery-dispatch.service';
import { DeliveryFailureReason, DeliveryStage } from '../entities/order.entity';
import { PaymentMethod } from '../entities/order.entity';
import { VehicleType } from '../../logistics/entities/driver.entity';
import { UserRole } from '../../users/entities/company-user.entity';

function makeOrder(overrides: Partial<Order> = {}): Order {
  const o = new Order();
  o.id = 'order-uuid-1';
  o.companyId = 'company-uuid-1';
  o.buyerId = 'buyer-uuid-1';
  o.buyerName = 'Juan Comprador';
  o.orderNumber = 'OBY-TEST-001';
  o.status = OrderStatus.NUEVO;
  o.items = [];
  o.messages = [];
  o.totalAmount = 500000;
  o.currency = 'ARS';
  return Object.assign(o, overrides);
}

const mockOrderRepo = {
  findOne: jest.fn(),
  increment: jest.fn(), // ADR-032: intentos del código
  find: jest.fn(),
  createQueryBuilder: jest.fn().mockReturnThis(),
  getManyAndCount: jest.fn(),
  create: jest.fn((data) => data),
  save: jest.fn(async (entity) => entity),
  // Ver ADR-017: claimOrder() usa un UPDATE atómico vía query builder.
  update: jest.fn().mockReturnThis(),
  set: jest.fn().mockReturnThis(),
  where: jest.fn().mockReturnThis(),
  execute: jest.fn(),
};

const mockItemRepo = {
  create: jest.fn((data) => data),
};
const mockMessageRepo = {
  create: jest.fn(),
  save: jest.fn(),
};

const mockStockService = {
  updateStock: jest.fn(),
  applyOrderMovement: jest.fn(),
};

const mockPaymentsService = {
  createPreference: jest.fn(),
  getPaymentInfo: jest.fn(),
};

const mockNotificationsService = {
  notifyOrderStatus: jest.fn(),
  sendToToken: jest.fn(),
};

const mockEmailService = {
  sendOrderStatusEmail: jest.fn(),
};

const mockBuyersService = {
  findById: jest.fn().mockResolvedValue(null),
};

const mockAfipService = {
  createInvoice: jest.fn().mockResolvedValue(null),
  getTaxpayerDetails: jest.fn().mockResolvedValue(null),
};

// Ver fase4c-entidad-driver.md: por default disponible, igual criterio que
// DriversService.isAvailable() sin fila en la tabla drivers.
const mockDriversService = {
  isAvailable: jest.fn().mockResolvedValue(true),
  getProfile: jest.fn().mockResolvedValue({ vehicleType: null }),
};

// Ver ADR-027: GoogleMapsService deshabilitado por default en los tests
// (sin API key) -- cada test de ruta sobreescribe el valor con mockResolvedValueOnce.
const mockGoogleMapsService = {
  calculateRoute: jest.fn().mockResolvedValue(null),
};

const mockLogisticsService = {
  getLocationForAssignment: jest.fn().mockResolvedValue(null),
};

const mockCompanyRepo = {
  findOne: jest.fn().mockResolvedValue(null),
};

const flush = () => new Promise((r) => setImmediate(r));

const mockProductRepo = {
  find: jest.fn().mockResolvedValue([]),
};

const mockPricesService = {
  resolve: jest.fn(),
};

const mockDeliveriesService = {
  findById: jest.fn().mockResolvedValue(null),
  findActiveAvailable: jest.fn().mockResolvedValue([]),
};

// DataSource mock que ejecuta el callback con repos mockeados
const mockDataSource = {
  transaction: jest.fn(async (cb) => {
    const orderRepo = {
      findOne: mockOrderRepo.findOne,
      save: mockOrderRepo.save,
    };
    const messageRepo = {
      create: jest.fn((data) => ({ ...data })),
      save: jest.fn(async (entity) => entity),
    };
    return cb({ save: mockOrderRepo.save, getRepository: (entity: any) => {
      if (entity === Order) return orderRepo;
      if (entity === Company) return mockCompanyRepo;
      return messageRepo;
    }});
  }),
};

// ADR-029: cálculo real (10% de comisión sobre el envío), sin escribir en la base.
const deliveryEarnings = new DeliveryEarningsService({} as any, {} as any, {} as any, { get: () => '10' } as any);
const recordDeliveredSpy = jest.spyOn(deliveryEarnings, 'recordDelivered').mockResolvedValue(undefined);

// ADR-030: aprobado por default; los tests de bloqueo lo cambian.
const mockDeliveryVerification = { orderBlockReason: jest.fn().mockResolvedValue(null) };

// ADR-031
const mockDeliveryAlerts = { notifyNewOrder: jest.fn().mockResolvedValue(undefined) };

// ADR-033: el despacho por ofertas se prueba en delivery-dispatch.service.spec.
const mockDispatch = {
  dispatch: jest.fn().mockResolvedValue(undefined),
  ordersOfferedToOthers: jest.fn().mockResolvedValue(new Set()),
  activeOfferFor: jest.fn().mockResolvedValue(null),
  pendingOfferForOrder: jest.fn().mockResolvedValue(null),
  markAccepted: jest.fn().mockResolvedValue('order-uuid-1'),
  cancelPendingForOrder: jest.fn().mockResolvedValue(undefined),
  reject: jest.fn().mockResolvedValue(true),
};

// ADR-032
const mockPrivateStorage = { put: jest.fn().mockResolvedValue(undefined), get: jest.fn(), delete: jest.fn() };

// ADR-028 (rev. 19/11): Google deshabilitado por default; cada test lo habilita.
const mockPlacesService = {
  isEnabled: jest.fn().mockReturnValue(false),
  getPlace: jest.fn(),
  getArea: jest.fn(),
  geocodeText: jest.fn().mockResolvedValue(null),
};

describe('OrdersService', () => {
  let service: OrdersService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        { provide: GooglePlacesService, useValue: mockPlacesService },
        OrdersService,
        { provide: getRepositoryToken(Order), useValue: mockOrderRepo },
        { provide: getRepositoryToken(OrderItem), useValue: mockItemRepo },
        { provide: getRepositoryToken(OrderMessage), useValue: mockMessageRepo },
        { provide: getRepositoryToken(Company), useValue: mockCompanyRepo },
        { provide: getRepositoryToken(Product), useValue: mockProductRepo },
        { provide: PricesService, useValue: mockPricesService },
        { provide: DeliveriesService, useValue: mockDeliveriesService },
        { provide: DeliveryEarningsService, useValue: deliveryEarnings },
        { provide: DeliveryVerificationService, useValue: mockDeliveryVerification },
        { provide: DeliveryAlertsService, useValue: mockDeliveryAlerts },
        { provide: PrivateStorageService, useValue: mockPrivateStorage },
        { provide: DeliveryDispatchService, useValue: mockDispatch },
        { provide: DataSource, useValue: mockDataSource },
        { provide: StockService, useValue: mockStockService },
        { provide: PaymentsService, useValue: mockPaymentsService },
        { provide: NotificationsService, useValue: mockNotificationsService },
        { provide: EmailService, useValue: mockEmailService },
        { provide: BuyersService, useValue: mockBuyersService },
        { provide: AfipService, useValue: mockAfipService },
        { provide: DriversService, useValue: mockDriversService },
        { provide: GoogleMapsService, useValue: mockGoogleMapsService },
        { provide: LogisticsService, useValue: mockLogisticsService },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
    jest.clearAllMocks();
  });

  describe('create() — cálculo de envío server-side (ver ADR-012)', () => {
    const baseDto = {
      companyId: 'company-uuid-1',
      items: [{ productId: 'p1', productName: 'Cemento', quantity: 2, unitPrice: 10000 }],
      buyerName: 'Juan',
      buyerEmail: 'juan@test.com',
      deliveryAddress: { street: 'Calle 1', city: 'CABA', province: 'CABA', postalCode: '1000' },
    } as any;

    it('sin zonas configuradas: shippingCost 0 y totalAmount = suma de items', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce(null);

      const order = await service.create('company-uuid-1', 'buyer-uuid-1', baseDto);

      expect(order.shippingCost).toBe(0);
      expect(order.totalAmount).toBe(20000);
    });

    it('con zona matcheando el código postal: suma shippingCost al total', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce({
        deliveryZones: [{
          id: 'zone-1', name: 'CABA', zipCodes: ['1000'],
          options: [{ type: FleetType.PROPIA, shippingCost: 5000, promisedHours: 24 }],
        }],
      });

      const order = await service.create('company-uuid-1', 'buyer-uuid-1', baseDto);

      expect(order.shippingCost).toBe(5000);
      expect(order.shippingZoneName).toBe('CABA');
      expect(order.totalAmount).toBe(25000);
    });

    it('código postal fuera de zona: no bloquea, shippingCost 0', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce({
        deliveryZones: [{
          id: 'zone-1', name: 'CABA', zipCodes: ['9999'],
          options: [{ type: FleetType.PROPIA, shippingCost: 5000, promisedHours: 24 }],
        }],
      });

      const order = await service.create('company-uuid-1', 'buyer-uuid-1', baseDto);

      expect(order.shippingCost).toBe(0);
      expect(order.totalAmount).toBe(20000);
    });
  });

  describe('create() — comisión de ObraYa (4%) y neto de la empresa', () => {
    const baseDto = {
      companyId: 'company-uuid-1',
      items: [{ productId: 'p1', productName: 'Cemento', quantity: 2, unitPrice: 10000 }],
      buyerName: 'Juan',
      buyerEmail: 'juan@test.com',
      deliveryAddress: { street: 'Calle 1', city: 'CABA', province: 'CABA', postalCode: '1000' },
    } as any;

    it('sin company (default 4%): platformCommissionAmount se calcula sobre itemsTotal, sin envío', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce(null);

      const order = await service.create('company-uuid-1', 'buyer-uuid-1', baseDto);

      expect(order.platformCommissionAmount).toBe(800); // 4% de 20000
    });

    it('con % negociado por empresa: usa platformCommissionPercent de la company', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce({ platformCommissionPercent: 10 });

      const order = await service.create('company-uuid-1', 'buyer-uuid-1', baseDto);

      expect(order.platformCommissionAmount).toBe(2000); // 10% de 20000
    });

    it('Efectivo/Transferencia: mpFeeAmount y netAmountToCompany se calculan al crear (no hay fee de MP)', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce(null);

      const order = await service.create('company-uuid-1', 'buyer-uuid-1', baseDto);

      expect(order.mpFeeAmount).toBe(0);
      expect(order.netAmountToCompany).toBe(order.totalAmount - order.platformCommissionAmount);
    });

    it('MercadoPago: mpFeeAmount y netAmountToCompany quedan null hasta que el webhook confirma el pago', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce(null);
      mockPaymentsService.createPreference.mockResolvedValueOnce({
        preferenceId: 'pref-1', initPoint: 'https://mp/pay',
      });

      const order = await service.create('company-uuid-1', 'buyer-uuid-1', {
        ...baseDto, paymentMethod: 'MercadoPago',
      });

      expect(order.mpFeeAmount).toBeNull();
      expect(order.netAmountToCompany).toBeNull();
    });

    it('envío no cuenta como venta: la comisión no se calcula sobre shippingCost', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce({
        deliveryZones: [{
          id: 'zone-1', name: 'CABA', zipCodes: ['1000'],
          options: [{ type: FleetType.PROPIA, shippingCost: 5000, promisedHours: 24 }],
        }],
        platformCommissionPercent: 4,
      });

      const order = await service.create('company-uuid-1', 'buyer-uuid-1', baseDto);

      expect(order.totalAmount).toBe(25000); // 20000 items + 5000 envío
      expect(order.platformCommissionAmount).toBe(800); // 4% de 20000, no de 25000
    });
  });

  describe('updateStatus() — transiciones válidas', () => {
    it('Nuevo → Aceptado: transición válida', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.NUEVO }));
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.ACEPTADO }));

      const result = await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.ACEPTADO },
        'user-1', 'Admin ObraYa',
      );
      expect(result.status).toBe(OrderStatus.ACEPTADO);
    });

    it('Aceptado → Preparacion: transición válida', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.ACEPTADO }));
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.PREPARACION }));

      const result = await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.PREPARACION },
        'user-1', 'Admin',
      );
      expect(result.status).toBe(OrderStatus.PREPARACION);
    });

    it('Preparacion → Despachado: transición válida', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.PREPARACION }));
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO }));

      const result = await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.DESPACHADO },
        'user-1', 'Admin',
      );
      expect(result.status).toBe(OrderStatus.DESPACHADO);
    });

    describe('despacho a repartidores (ADR-031/033)', () => {
      const despachadoTercerizado = (extra: any = {}) =>
        makeOrder({
          status: OrderStatus.DESPACHADO,
          fleetType: FleetType.TERCERIZADA,
          deliveryAddress: { street: 'X', city: 'CABA', province: 'BA', postalCode: '1173' } as any,
          ...extra,
        });

      it('al despachar arranca el despacho del pedido', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.PREPARACION }));
        mockOrderRepo.findOne.mockResolvedValueOnce(despachadoTercerizado());
        await service.updateStatus('order-uuid-1', 'company-uuid-1', { status: OrderStatus.DESPACHADO }, 'u1', 'Admin');
        await flush();
        expect(mockDispatch.dispatch).toHaveBeenCalledWith(expect.objectContaining({ id: 'order-uuid-1' }), []);
      });

      it('si un repartidor lo libera, se despacha sin él', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(despachadoTercerizado({ assignedDeliveryId: 'el-que-suelta' }));
        await service.unassignOrderForDelivery('order-uuid-1', 'el-que-suelta');
        await flush();
        expect(mockDispatch.dispatch).toHaveBeenCalledWith(expect.objectContaining({ id: 'order-uuid-1' }), ['el-que-suelta']);
      });

      it('si falla el despacho, el cambio de estado no se rompe', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.PREPARACION }));
        mockOrderRepo.findOne.mockResolvedValueOnce(despachadoTercerizado());
        mockDispatch.dispatch.mockRejectedValueOnce(new Error('db caída'));
        const res = await service.updateStatus('order-uuid-1', 'company-uuid-1', { status: OrderStatus.DESPACHADO }, 'u1', 'Admin');
        await flush();
        expect(res.status).toBe(OrderStatus.DESPACHADO);
      });

      it('no se puede reclamar un pedido que se le está ofreciendo a otro', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(despachadoTercerizado());
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.AUTO, zipCodes: ['1173'] });
        mockDispatch.pendingOfferForOrder.mockResolvedValueOnce({ id: 'of-1', deliveryId: 'otro', orderId: 'order-uuid-1' });
        await expect(service.claimOrderForDelivery('order-uuid-1', 'd1')).rejects.toThrow('ofreciendo a otro');
      });

      it('la lista de disponibles no muestra lo que se le ofrece a otro', async () => {
        mockDispatch.ordersOfferedToOthers.mockResolvedValueOnce(new Set(['ofrecido']));
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.AUTO, zipCodes: ['1173'] });
        const qb: any = {
          leftJoinAndSelect: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          getMany: jest.fn().mockResolvedValue([despachadoTercerizado({ id: 'ofrecido' }), despachadoTercerizado({ id: 'libre' })]),
        };
        mockOrderRepo.createQueryBuilder.mockReturnValueOnce(qb);
        const res = await service.findAvailableForDelivery('d1');
        expect(res.map((o) => o.id)).toEqual(['libre']);
      });
    });

    it('Despachado → Entregado: transición válida', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO }));
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.ENTREGADO }));

      const result = await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.ENTREGADO },
        'user-1', 'Admin',
      );
      expect(result.status).toBe(OrderStatus.ENTREGADO);
    });
  });

  describe('updateStatus() — movimientos de stock (bug #13 QA 18/11)', () => {
    const items = [{ productId: 'prod-yeso', variantId: null, quantity: 1 }] as any;

    async function transition(from: OrderStatus, to: OrderStatus, extra: any = {}) {
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: from, items }));
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: to, items }));
      await service.updateStatus('order-uuid-1', 'company-uuid-1', { status: to, ...extra }, 'user-1', 'Admin');
    }

    it('Aceptar reserva el stock y nunca pisa la cantidad total', async () => {
      await transition(OrderStatus.NUEVO, OrderStatus.ACEPTADO);
      expect(mockStockService.applyOrderMovement).toHaveBeenCalledWith(
        expect.anything(), 'reserve', items,
        { id: 'order-uuid-1', orderNumber: 'OBY-TEST-001' }, 'user-1',
      );
      expect(mockStockService.updateStock).not.toHaveBeenCalled();
    });

    it('Despachar descuenta el stock', async () => {
      await transition(OrderStatus.PREPARACION, OrderStatus.DESPACHADO);
      expect(mockStockService.applyOrderMovement).toHaveBeenCalledWith(
        expect.anything(), 'consume', items, expect.anything(), 'user-1',
      );
    });

    it('Cancelar un pedido aceptado libera la reserva', async () => {
      await transition(OrderStatus.ACEPTADO, OrderStatus.CANCELADO, { rejectionReason: 'Sin stock' });
      expect(mockStockService.applyOrderMovement).toHaveBeenCalledWith(
        expect.anything(), 'release', items, expect.anything(), 'user-1',
      );
    });

    it('Cancelar un pedido Nuevo no toca el stock (nunca se reservó)', async () => {
      await transition(OrderStatus.NUEVO, OrderStatus.CANCELADO, { rejectionReason: 'Sin stock' });
      expect(mockStockService.applyOrderMovement).not.toHaveBeenCalled();
    });

    it('Preparacion y Entregado no mueven stock', async () => {
      await transition(OrderStatus.ACEPTADO, OrderStatus.PREPARACION);
      await transition(OrderStatus.DESPACHADO, OrderStatus.ENTREGADO);
      expect(mockStockService.applyOrderMovement).not.toHaveBeenCalled();
    });
  });

  describe('aviso al comprador (bug #10 QA 18/11)', () => {
    it('updateStatus manda el mail con el detalle del pedido y el nombre del comercio', async () => {
      const items = [{ productName: 'Yeso', quantity: 1, subtotal: 150000 }] as any;
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO, items }));
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.ENTREGADO, items, actualDeliveryDate: new Date('2026-11-18T18:30:00Z') }));
      mockBuyersService.findById.mockResolvedValueOnce({ email: 'juan@test.com', firstName: 'Juan' });
      mockCompanyRepo.findOne.mockResolvedValueOnce({ razonSocial: 'Certezza' });

      await service.updateStatus('order-uuid-1', 'company-uuid-1', { status: OrderStatus.ENTREGADO }, 'u1', 'Admin');
      await flush();

      expect(mockEmailService.sendOrderStatusEmail).toHaveBeenCalledWith(
        'juan@test.com',
        expect.objectContaining({
          orderNumber: 'OBY-TEST-001',
          status: OrderStatus.ENTREGADO,
          buyerFirstName: 'Juan',
          companyName: 'Certezza',
          items: [{ productName: 'Yeso', quantity: 1, subtotal: 150000 }],
          date: new Date('2026-11-18T18:30:00Z'),
        }),
      );
    });

    it('markDeliveredByDelivery ahora también avisa al comprador (antes no mandaba nada)', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDeliveryId: 'del-1', deliveryStage: DeliveryStage.PICKED_UP, deliveryCode: '4821' }),
      );
      mockBuyersService.findById.mockResolvedValueOnce({ email: 'juan@test.com', firstName: 'Juan', fcmToken: 'tok' });

      await service.markDeliveredByDelivery('order-uuid-1', 'del-1', 'Repartidor', { code: '4821' });
      await flush();

      expect(mockNotificationsService.notifyOrderStatus).toHaveBeenCalledWith('tok', 'OBY-TEST-001', OrderStatus.ENTREGADO, { pickup: false });
      expect(mockEmailService.sendOrderStatusEmail).toHaveBeenCalledWith(
        'juan@test.com',
        expect.objectContaining({ status: OrderStatus.ENTREGADO }),
      );
    });

    describe('ganancias del repartidor (ADR-029)', () => {
      it('al entregar guarda la ganancia, registra el libro y saca el envío del neto del comercio', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(
          makeOrder({
            status: OrderStatus.DESPACHADO,
            assignedDeliveryId: 'del-1',
            deliveryStage: DeliveryStage.ARRIVING,
            deliveryCode: '4821',
            paymentMethod: PaymentMethod.EFECTIVO,
            totalAmount: 1880000,
            shippingCost: 80000,
            platformCommissionAmount: 72000,
            mpFeeAmount: 0,
            netAmountToCompany: 1808000,
          }),
        );

        const res: any = await service.markDeliveredByDelivery('order-uuid-1', 'del-1', 'Repartidor', { code: '4821' });

        const saved = mockOrderRepo.save.mock.calls.at(-1)![0];
        expect(saved.deliveryEarningAmount).toBe(72000); // 80000 − 10%
        expect(saved.deliveryPlatformFeeAmount).toBe(8000);
        expect(saved.netAmountToCompany).toBe(1880000 - 72000 - 80000);
        expect(recordDeliveredSpy).toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ id: 'order-uuid-1' }),
          'del-1',
          { earning: 72000, platformFee: 8000, cashToCollect: 1880000 },
        );
        // El repartidor ve su ganancia, no el desglose interno.
        expect(res.deliveryPay).toEqual({ earning: 72000, platformFee: 8000, cashToCollect: 1880000 });
        expect(res.netAmountToCompany).toBeUndefined();
        expect(res.deliveryEarningAmount).toBeUndefined();
      });

      it('con Mercado Pago sin acreditar no inventa el neto (lo calcula el webhook)', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(
          makeOrder({
            status: OrderStatus.DESPACHADO,
            assignedDeliveryId: 'del-1',
            deliveryStage: DeliveryStage.PICKED_UP,
            deliveryCode: '4821',
            paymentMethod: PaymentMethod.MERCADO_PAGO,
            shippingCost: 50000,
            netAmountToCompany: null,
          }),
        );
        const res: any = await service.markDeliveredByDelivery('order-uuid-1', 'del-1', 'Repartidor', { code: '4821' });
        expect(mockOrderRepo.save.mock.calls.at(-1)![0].netAmountToCompany).toBeNull();
        expect(res.deliveryPay.cashToCollect).toBe(0);
      });
    });

    it('si falla buscar al comprador no rompe el cambio de estado', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.NUEVO }));
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.ACEPTADO }));
      mockBuyersService.findById.mockRejectedValueOnce(new Error('db caída'));

      const res = await service.updateStatus('order-uuid-1', 'company-uuid-1', { status: OrderStatus.ACEPTADO }, 'u1', 'Admin');
      await flush();
      expect(res.status).toBe(OrderStatus.ACEPTADO);
      expect(mockEmailService.sendOrderStatusEmail).not.toHaveBeenCalled();
    });
  });

  describe('createForBuyer() — precios calculados en el servidor (seguridad 19/11)', () => {
    const product = { id: 'prod-1', name: 'Cemento x 50 KG', sku: 'CEM50', companyId: 'company-uuid-1', variants: [{ id: 'var-1', name: 'Pallet', skuVariant: 'CEM50-P' }] };
    const baseDto: any = {
      companyId: 'company-uuid-1',
      buyerName: 'Juan',
      buyerEmail: 'juan@test.com',
      deliveryAddress: { street: 'X 1', city: 'CABA', province: 'BA', postalCode: '1043' },
      paymentMethod: 'Efectivo',
    };

    beforeEach(() => {
      mockOrderRepo.create.mockImplementation((data) => data);
      mockOrderRepo.save.mockImplementation(async (e) => ({ id: 'order-new', ...e }));
    });

    it('ignora el unitPrice manipulado por el cliente y usa el precio de la base', async () => {
      mockProductRepo.find.mockResolvedValueOnce([product]);
      mockPricesService.resolve.mockResolvedValueOnce({ finalPrice: 1500000, discountPercent: 0 });

      const order: any = await service.createForBuyer('buyer-1', {
        ...baseDto,
        items: [{ productId: 'prod-1', productName: 'lo que sea', quantity: 2, unitPrice: 100 }],
      });

      expect(order.items[0]).toEqual(expect.objectContaining({
        unitPrice: 1500000,
        subtotal: 3000000,
        productName: 'Cemento x 50 KG',
        productSku: 'CEM50',
      }));
      expect(order.totalAmount).toBe(3000000);
      expect(mockPricesService.resolve).toHaveBeenCalledWith('prod-1', 'B2C', 2, undefined);
    });

    it('aplica el descuento por volumen que resuelve el servidor', async () => {
      mockProductRepo.find.mockResolvedValueOnce([product]);
      mockPricesService.resolve.mockResolvedValueOnce({ finalPrice: 900, discountPercent: 10 });
      const order: any = await service.createForBuyer('buyer-1', { ...baseDto, items: [{ productId: 'prod-1', productName: 'x', quantity: 20, unitPrice: 1, discountPercent: 90 }] });
      expect(order.items[0].discountPercent).toBe(10);
      expect(order.items[0].unitPrice).toBe(900);
    });

    it('producto de otra empresa o inactivo: BadRequest y no crea el pedido', async () => {
      mockProductRepo.find.mockResolvedValueOnce([]);
      await expect(
        service.createForBuyer('buyer-1', { ...baseDto, items: [{ productId: 'ajeno', productName: 'Ajeno', quantity: 1, unitPrice: 1 }] }),
      ).rejects.toThrow(BadRequestException);
      expect(mockOrderRepo.save).not.toHaveBeenCalled();
      expect(mockProductRepo.find).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ companyId: 'company-uuid-1', isActive: true }),
      }));
    });

    it('producto sin precio cargado: BadRequest', async () => {
      mockProductRepo.find.mockResolvedValueOnce([product]);
      mockPricesService.resolve.mockResolvedValueOnce(null);
      await expect(
        service.createForBuyer('buyer-1', { ...baseDto, items: [{ productId: 'prod-1', productName: 'x', quantity: 1, unitPrice: 1 }] }),
      ).rejects.toThrow('no tiene precio');
    });

    it('variante que no es del producto: BadRequest', async () => {
      mockProductRepo.find.mockResolvedValueOnce([product]);
      await expect(
        service.createForBuyer('buyer-1', { ...baseDto, items: [{ productId: 'prod-1', variantId: 'otra', productName: 'x', quantity: 1, unitPrice: 1 }] }),
      ).rejects.toThrow(BadRequestException);
    });

    it('con variante: usa nombre y SKU de la variante', async () => {
      mockProductRepo.find.mockResolvedValueOnce([product]);
      mockPricesService.resolve.mockResolvedValueOnce({ finalPrice: 5000, discountPercent: 0 });
      const order: any = await service.createForBuyer('buyer-1', { ...baseDto, items: [{ productId: 'prod-1', variantId: 'var-1', productName: 'x', quantity: 1, unitPrice: 1 }] });
      expect(order.items[0]).toEqual(expect.objectContaining({ productName: 'Cemento x 50 KG - Pallet', productSku: 'CEM50-P' }));
    });
  });

  describe('ADR-032 — viaje, código de entrega y entrega fallida', () => {
    const enViaje = (extra: any = {}) =>
      makeOrder({
        status: OrderStatus.DESPACHADO,
        assignedDeliveryId: 'del-1',
        deliveryStage: DeliveryStage.ASSIGNED,
        deliveryCode: '4821',
        deliveryCodeAttempts: 0,
        shippingCost: 80000,
        deliveryGeo: { lat: -34.6036, lng: -58.4208 } as any,
        ...extra,
      });
    const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50)]);

    it('todo pedido nuevo tiene un código de 4 dígitos', () => {
      const o = makeOrder();
      o.assignDeliveryCode();
      expect(o.deliveryCode).toMatch(/^\d{4}$/);
    });

    it('el repartidor nunca recibe el código ni los intentos', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje());
      const res: any = await service.markPickedUp('order-uuid-1', 'del-1', 'Ana');
      expect(res.deliveryCode).toBeUndefined();
      expect(res.deliveryCodeAttempts).toBeUndefined();
      expect(res.deliveryCodeAttemptsLeft).toBe(5);
    });

    it('retiro → llegando, en orden, y al llegar le manda el código al comprador', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje());
      await expect(service.markArriving('order-uuid-1', 'del-1', 'Ana')).rejects.toThrow('retiraste');

      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje());
      const picked: any = await service.markPickedUp('order-uuid-1', 'del-1', 'Ana');
      expect(picked.deliveryStage).toBe(DeliveryStage.PICKED_UP);

      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.PICKED_UP }));
      mockBuyersService.findById.mockResolvedValueOnce({ fcmToken: 'tok-comprador' });
      await service.markArriving('order-uuid-1', 'del-1', 'Ana');
      await flush();
      expect(mockNotificationsService.sendToToken).toHaveBeenCalledWith(
        'tok-comprador',
        'Tu pedido está llegando',
        expect.stringContaining('4821'),
        expect.anything(),
      );
    });

    it('no se puede entregar sin haberlo retirado', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje());
      await expect(service.markDeliveredByDelivery('order-uuid-1', 'del-1', 'Ana', { code: '4821' })).rejects.toThrow('retiraste');
    });

    it('código incorrecto: suma un intento y dice cuántos quedan', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.ARRIVING, deliveryCodeAttempts: 2 }));
      await expect(service.markDeliveredByDelivery('order-uuid-1', 'del-1', 'Ana', { code: '1111' })).rejects.toThrow(
        'Te quedan 2 intentos',
      );
      expect(mockOrderRepo.increment).toHaveBeenCalledWith({ id: 'order-uuid-1' }, 'deliveryCodeAttempts', 1);
    });

    it('con 5 intentos fallidos ni el código correcto sirve: solo foto', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.ARRIVING, deliveryCodeAttempts: 5 }));
      await expect(service.markDeliveredByDelivery('order-uuid-1', 'del-1', 'Ana', { code: '4821' })).rejects.toThrow('foto');
    });

    it('código correcto: entrega con prueba y distancia a la dirección', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.ARRIVING }));
      await service.markDeliveredByDelivery('order-uuid-1', 'del-1', 'Ana', { code: '48-21', lat: -34.6036, lng: -58.4218 });
      const saved = mockOrderRepo.save.mock.calls.at(-1)![0];
      expect(saved.status).toBe(OrderStatus.ENTREGADO);
      expect(saved.deliveryProof).toEqual(expect.objectContaining({ method: 'code', distanceMeters: expect.any(Number) }));
      expect(saved.deliveryProof.distanceMeters).toBeGreaterThan(50);
      expect(saved.deliveryProof.distanceMeters).toBeLessThan(150);
      expect(recordDeliveredSpy).toHaveBeenCalled();
    });

    it('sin código: exige nota y foto real, y la guarda en el bucket privado', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.ARRIVING }));
      await expect(
        service.markDeliveredWithPhoto('order-uuid-1', 'del-1', 'Ana', { buffer: JPG, size: JPG.length }, { note: 'ok' }),
      ).rejects.toThrow('quién recibió');

      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.ARRIVING }));
      const pdf = Buffer.from('%PDF-1.4');
      await expect(
        service.markDeliveredWithPhoto('order-uuid-1', 'del-1', 'Ana', { buffer: pdf, size: pdf.length }, { note: 'Lo recibió Juan en portería' }),
      ).rejects.toThrow('foto');

      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.ARRIVING }));
      const res: any = await service.markDeliveredWithPhoto(
        'order-uuid-1',
        'del-1',
        'Ana',
        { buffer: JPG, size: JPG.length },
        { note: 'Lo recibió Juan en portería' },
      );
      expect(mockPrivateStorage.put).toHaveBeenCalledWith(expect.stringMatching(/^orders\/order-uuid-1\/proof\/.+\.jpg$/), JPG, 'image/jpeg');
      const saved = mockOrderRepo.save.mock.calls.at(-1)![0];
      expect(saved.deliveryProof).toEqual(expect.objectContaining({ method: 'photo', note: 'Lo recibió Juan en portería' }));
      expect(res.deliveryProof.photoKey).toBeUndefined();
    });

    it('entrega fallida: solo después de retirar, sin ganancia, y "otro" exige nota', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje());
      await expect(
        service.markDeliveryFailed('order-uuid-1', 'del-1', 'Ana', { reason: DeliveryFailureReason.BUYER_ABSENT }),
      ).rejects.toThrow('soltalo');

      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.ARRIVING }));
      await expect(
        service.markDeliveryFailed('order-uuid-1', 'del-1', 'Ana', { reason: DeliveryFailureReason.OTHER }),
      ).rejects.toThrow('Contá qué pasó');

      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.ARRIVING }));
      await service.markDeliveryFailed('order-uuid-1', 'del-1', 'Ana', { reason: DeliveryFailureReason.BUYER_ABSENT, note: 'Toqué timbre 3 veces' });
      const saved = mockOrderRepo.save.mock.calls.at(-1)![0];
      expect(saved.status).toBe(OrderStatus.DESPACHADO);
      expect(saved.deliveryStage).toBe(DeliveryStage.FAILED);
      expect(saved.deliveryFailure).toEqual(expect.objectContaining({ reason: 'buyer_absent', note: 'Toqué timbre 3 veces', deliveryId: 'del-1' }));
      expect(recordDeliveredSpy).not.toHaveBeenCalled();
    });

    it('devuelto al local y vuelto a despachar: queda libre para otro repartidor', async () => {
      const failure = { reason: DeliveryFailureReason.BUYER_ABSENT, deliveryId: 'del-1', at: '2026-11-29T15:00:00Z' };
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.FAILED, deliveryFailure: failure }));
      await service.markReturnedByDelivery('order-uuid-1', 'del-1', 'Ana');
      expect(mockOrderRepo.save.mock.calls.at(-1)![0].deliveryStage).toBe(DeliveryStage.RETURNED);

      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.ASSIGNED }));
      await expect(service.redispatch('order-uuid-1', 'company-uuid-1', 'u1', 'Admin')).rejects.toThrow('devuelto');

      mockOrderRepo.findOne.mockResolvedValueOnce(
        enViaje({ deliveryStage: DeliveryStage.RETURNED, deliveryFailure: failure, deliveryCodeAttempts: 3, fleetType: FleetType.TERCERIZADA }),
      );
      await service.redispatch('order-uuid-1', 'company-uuid-1', 'u1', 'Admin');
      const saved = mockOrderRepo.save.mock.calls.at(-1)![0];
      expect(saved.assignedDeliveryId).toBeNull();
      expect(saved.deliveryStage).toBeNull();
      expect(saved.deliveryCodeAttempts).toBe(0);
      expect(saved.deliveryCode).toBe('4821');
    });

    it('una vez retirado no se puede soltar', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje({ deliveryStage: DeliveryStage.PICKED_UP }));
      await expect(service.unassignOrderForDelivery('order-uuid-1', 'del-1')).rejects.toThrow('no entregado');
    });

    it('el comercio no puede marcar Entregado un pedido de un repartidor independiente', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(enViaje());
      await expect(
        service.updateStatus('order-uuid-1', 'company-uuid-1', { status: OrderStatus.ENTREGADO }, 'u1', 'Admin'),
      ).rejects.toThrow('repartidor de ObraYa');
    });
  });

  describe('ADR-028 — opciones de envío, peso y vehículo', () => {
    const zoneCompany = {
      id: 'company-uuid-1',
      deliveryZones: [{
        id: 'z1', name: 'Almagro', zipCodes: ['1173'],
        options: [
          { type: FleetType.TERCERIZADA, shippingCost: 80000, promisedHours: 24 },
          { type: FleetType.RETIRO_LOCAL, shippingCost: 0, promisedHours: 2, pickupAddress: 'Av. Corrientes 1234', pickupHours: 'Lun a Vie 8 a 17' },
        ],
      }],
    };
    const dto = (extra: any = {}) => ({
      companyId: 'company-uuid-1',
      buyerName: 'Juan', buyerEmail: 'j@t.com',
      deliveryAddress: { street: 'X 1', city: 'CABA', province: 'BA', postalCode: '1173' },
      items: [{ productId: 'cem', productName: 'Cemento', quantity: 3, unitPrice: 1000 }],
      ...extra,
    });

    beforeEach(() => {
      mockOrderRepo.create.mockImplementation((data) => data);
      mockOrderRepo.save.mockImplementation(async (e) => ({ id: 'order-new', ...e }));
    });

    it('create: guarda la opción elegida, cobra su costo y calcula el peso (3 × 50 kg = 150)', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce(zoneCompany);
      mockProductRepo.find.mockResolvedValueOnce([{ id: 'cem', weightKg: 50 }]);
      const order: any = await service.create('company-uuid-1', 'b1', dto({ fleetType: FleetType.TERCERIZADA }) as any);
      expect(order.fleetType).toBe(FleetType.TERCERIZADA);
      expect(order.shippingCost).toBe(80000);
      expect(order.totalAmount).toBe(3000 + 80000);
      expect(order.totalWeightKg).toBe(150);
      expect(order.weightIncomplete).toBe(false);
      expect(order.pickupInfo).toBeNull();
    });

    it('create: retiro guarda dirección y horario y no cobra envío', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce(zoneCompany);
      const order: any = await service.create('company-uuid-1', 'b1', dto({ fleetType: FleetType.RETIRO_LOCAL }) as any);
      expect(order.shippingCost).toBe(0);
      expect(order.pickupInfo).toEqual({ address: 'Av. Corrientes 1234', hours: 'Lun a Vie 8 a 17' });
    });

    it('create: opción que la zona no ofrece → BadRequest', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce(zoneCompany);
      await expect(service.create('company-uuid-1', 'b1', dto({ fleetType: FleetType.PROPIA }) as any)).rejects.toThrow(BadRequestException);
    });

    it('create: zona con varias opciones y sin elegir → BadRequest', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce(zoneCompany);
      await expect(service.create('company-uuid-1', 'b1', dto() as any)).rejects.toThrow('Elegí una opción de envío');
    });

    it('create: producto sin peso → weightIncomplete', async () => {
      mockCompanyRepo.findOne.mockResolvedValueOnce(zoneCompany);
      mockProductRepo.find.mockResolvedValueOnce([{ id: 'cem', weightKg: null }]);
      const order: any = await service.create('company-uuid-1', 'b1', dto({ fleetType: FleetType.TERCERIZADA }) as any);
      expect(order.weightIncomplete).toBe(true);
    });

    it('rev. 19/11: con placeId usa Google, cobra por distancia y guarda la ubicación', async () => {
      mockPlacesService.isEnabled.mockReturnValue(true);
      mockPlacesService.getPlace.mockResolvedValueOnce({
        placeId: 'ChIJ_addr_almagro_123', formattedAddress: '', lat: -34.6036, lng: -58.4208, street: 'Av. Corrientes 3800',
        postalCode: 'C1194', locality: 'Buenos Aires', province: 'CABA', areaNames: ['Almagro'],
      });
      mockCompanyRepo.findOne.mockResolvedValueOnce({
        id: 'company-uuid-1',
        shippingConfig: {
          origin: { placeId: 'l', address: 'Obelisco', lat: -34.6037, lng: -58.3816 },
          rings: [{ id: 'r', maxKm: 5, options: [{ type: FleetType.TERCERIZADA, shippingCost: 80000, promisedHours: 24 }] }],
          pickup: null,
        },
      });
      const order: any = await service.create('company-uuid-1', 'b1', dto({
        deliveryAddress: { street: 'Av. Corrientes 3800', city: 'CABA', province: 'CABA', placeId: 'ChIJ_addr_almagro_123' },
      }) as any);
      expect(order.shippingCost).toBe(80000);
      expect(order.shippingZoneName).toBe('Hasta 5 km');
      expect(order.deliveryAddress.postalCode).toBe('C1194');
      expect(order.deliveryGeo).toEqual(expect.objectContaining({ placeId: 'ChIJ_addr_almagro_123', areaNames: ['Almagro'] }));
      expect(order.deliveryGeo.distanceKm).toBeGreaterThan(3);
      mockPlacesService.isEnabled.mockReturnValue(false);
    });

    describe('delivery independiente', () => {
      const despachado = (extra: any = {}) => makeOrder({
        status: OrderStatus.DESPACHADO,
        fleetType: FleetType.TERCERIZADA,
        deliveryAddress: { street: 'X', city: 'CABA', province: 'BA', postalCode: '1173' },
        totalWeightKg: 150,
        weightIncomplete: false,
        ...extra,
      });
      const qb: any = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn(),
      };
      beforeEach(() => {
        mockOrderRepo.createQueryBuilder.mockReturnValue(qb);
      });
      afterEach(() => {
        mockOrderRepo.createQueryBuilder.mockReturnThis();
      });

      it('ve solo pedidos de sus zonas que su vehículo puede llevar', async () => {
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.AUTO, zipCodes: ['1173'] });
        qb.getMany.mockResolvedValueOnce([
          despachado({ id: 'ok' }),
          despachado({ id: 'otra-zona', deliveryAddress: { postalCode: '1600' } }),
          despachado({ id: 'muy-pesado', totalWeightKg: 400 }),
        ]);
        const res = await service.findAvailableForDelivery('d1');
        expect(res.map((o) => o.id)).toEqual(['ok']);
      });

      it('sin verificación aprobada no ve pedidos (ADR-030)', async () => {
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.AUTO, zipCodes: ['1173'] });
        mockDeliveryVerification.orderBlockReason.mockResolvedValueOnce('Para tomar pedidos primero tenés que verificar tu identidad');
        expect(await service.findAvailableForDelivery('d1')).toEqual([]);
        // Corta antes de consultar pedidos.
        expect(qb.getMany).not.toHaveBeenCalled();
      });

      it('sin verificación aprobada no puede reclamar aunque conozca el id (ADR-030)', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(despachado({ id: 'ok' }));
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.AUTO, zipCodes: ['1173'] });
        mockDeliveryVerification.orderBlockReason.mockResolvedValueOnce('Licencia de conducir: venció');
        await expect(service.claimOrderForDelivery('ok', 'd1')).rejects.toThrow('Licencia de conducir: venció');
      });

      it('cada pedido disponible muestra cuánto gana el repartidor (ADR-029)', async () => {
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.AUTO, zipCodes: ['1173'] });
        qb.getMany.mockResolvedValueOnce([despachado({ id: 'ok', shippingCost: 120000, paymentMethod: PaymentMethod.TRANSFERENCIA })]);
        const [o]: any[] = await service.findAvailableForDelivery('d1');
        expect(o.deliveryPay).toEqual({ earning: 108000, platformFee: 12000, cashToCollect: 0 });
      });

      it('bicicleta no ve 3 bolsas de cemento (150 kg)', async () => {
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.BICICLETA, zipCodes: ['1173'] });
        qb.getMany.mockResolvedValueOnce([despachado()]);
        expect(await service.findAvailableForDelivery('d1')).toEqual([]);
      });

      it('moto no ve un pedido liviano pero con productos sin peso (se trata como grande)', async () => {
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.MOTO, zipCodes: ['1173'] });
        qb.getMany.mockResolvedValueOnce([despachado({ totalWeightKg: 2, weightIncomplete: true })]);
        expect(await service.findAvailableForDelivery('d1')).toEqual([]);
      });

      it('sin zonas cargadas no ve nada', async () => {
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.CAMION, zipCodes: [] });
        expect(await service.findAvailableForDelivery('d1')).toEqual([]);
        expect(qb.getMany).not.toHaveBeenCalled();
      });

      it('rev. 19/11: matchea por barrios de Google', async () => {
        mockDeliveriesService.findById.mockResolvedValueOnce({
          vehicleType: VehicleType.AUTO, zipCodes: [],
          areas: [{ placeId: 'a', name: 'Almagro', province: 'CABA' }],
        });
        qb.getMany.mockResolvedValueOnce([
          despachado({ id: 'en-almagro', deliveryAddress: { postalCode: 'C1194' }, deliveryGeo: { areaNames: ['Almagro'], province: 'CABA' } }),
          despachado({ id: 'en-caballito', deliveryAddress: { postalCode: 'C1405' }, deliveryGeo: { areaNames: ['Caballito'], province: 'CABA' } }),
        ]);
        const res = await service.findAvailableForDelivery('d1');
        expect(res.map((o) => o.id)).toEqual(['en-almagro']);
      });

      it('el claim valida las mismas reglas: flota propia → Forbidden', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(despachado({ fleetType: FleetType.PROPIA }));
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.CAMION, zipCodes: ['1173'] });
        await expect(service.claimOrderForDelivery('order-uuid-1', 'd1')).rejects.toThrow(ForbiddenException);
        expect(mockOrderRepo.execute).not.toHaveBeenCalled();
      });

      it('el claim valida vehículo: moto con 150 kg → Forbidden', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(despachado());
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.MOTO, zipCodes: ['1173'] });
        await expect(service.claimOrderForDelivery('order-uuid-1', 'd1')).rejects.toThrow('Tu vehículo no puede llevar este pedido');
      });

      it('pedido anterior a ADR-028 (fleetType null) se trata como tercerizada', async () => {
        mockDeliveriesService.findById.mockResolvedValueOnce({ vehicleType: VehicleType.CAMIONETA, zipCodes: ['1173'] });
        qb.getMany.mockResolvedValueOnce([despachado({ fleetType: null })]);
        expect(await service.findAvailableForDelivery('d1')).toHaveLength(1);
      });
    });

    describe('repartidor interno', () => {
      it('no puede reclamar un pedido con retiro', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO, fleetType: FleetType.RETIRO_LOCAL }));
        await expect(service.claimOrder('order-uuid-1', 'company-uuid-1', 'u1')).rejects.toThrow(BadRequestException);
      });

      it('en bicicleta no puede reclamar 150 kg', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO, fleetType: FleetType.PROPIA, totalWeightKg: 150 }));
        mockDriversService.getProfile.mockResolvedValueOnce({ vehicleType: VehicleType.BICICLETA });
        await expect(service.claimOrder('order-uuid-1', 'company-uuid-1', 'u1')).rejects.toThrow(ForbiddenException);
      });

      it('sin vehículo cargado puede reclamar (decide el comercio)', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO, fleetType: FleetType.PROPIA, totalWeightKg: 900 }));
        mockOrderRepo.execute.mockResolvedValueOnce({ affected: 1 });
        mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO }));
        await expect(service.claimOrder('order-uuid-1', 'company-uuid-1', 'u1')).resolves.toBeDefined();
      });
    });

    describe('aviso al comercio', () => {
      it('pedido tercerizado sin ningún delivery que pueda llevarlo → deliveryWarning', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({
          status: OrderStatus.DESPACHADO, fleetType: FleetType.TERCERIZADA, totalWeightKg: 150,
          deliveryAddress: { postalCode: '1173' } as any,
        }));
        mockDeliveriesService.findActiveAvailable.mockResolvedValueOnce([{ vehicleType: VehicleType.MOTO, zipCodes: ['1173'] }]);
        const order: any = await service.findOne('order-uuid-1', 'company-uuid-1');
        expect(order.deliveryWarning).toContain('flota propia');
      });

      it('con un delivery que puede → sin aviso', async () => {
        mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({
          status: OrderStatus.DESPACHADO, fleetType: FleetType.TERCERIZADA, totalWeightKg: 150,
          deliveryAddress: { postalCode: '1173' } as any,
        }));
        mockDeliveriesService.findActiveAvailable.mockResolvedValueOnce([{ vehicleType: VehicleType.CAMIONETA, zipCodes: ['1173'] }]);
        const order: any = await service.findOne('order-uuid-1', 'company-uuid-1');
        expect(order.deliveryWarning).toBeNull();
      });
    });
  });

  describe('updateStatus() — transiciones inválidas', () => {
    it('Nuevo → Despachado: lanza BadRequestException', async () => {
      mockOrderRepo.findOne.mockResolvedValue(makeOrder({ status: OrderStatus.NUEVO }));

      await expect(
        service.updateStatus('order-uuid-1', 'company-uuid-1', { status: OrderStatus.DESPACHADO }, 'u1', 'Admin'),
      ).rejects.toThrow(BadRequestException);
    });

    it('Entregado → Aceptado: lanza BadRequestException (estado final)', async () => {
      mockOrderRepo.findOne.mockResolvedValue(makeOrder({ status: OrderStatus.ENTREGADO }));

      await expect(
        service.updateStatus('order-uuid-1', 'company-uuid-1', { status: OrderStatus.ACEPTADO }, 'u1', 'Admin'),
      ).rejects.toThrow(BadRequestException);
    });

    it('Cancelado → Nuevo: lanza BadRequestException (estado terminal)', async () => {
      mockOrderRepo.findOne.mockResolvedValue(makeOrder({ status: OrderStatus.CANCELADO }));

      await expect(
        service.updateStatus('order-uuid-1', 'company-uuid-1', { status: OrderStatus.NUEVO }, 'u1', 'Admin'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('updateStatus() — cancelación', () => {
    it('Cancelar sin motivo: lanza BadRequestException', async () => {
      mockOrderRepo.findOne.mockResolvedValue(makeOrder({ status: OrderStatus.NUEVO }));

      await expect(
        service.updateStatus(
          'order-uuid-1', 'company-uuid-1',
          { status: OrderStatus.CANCELADO }, // sin rejectionReason
          'u1', 'Admin',
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('Cancelar con motivo: transición válida desde Nuevo', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.NUEVO }));
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.CANCELADO, rejectionReason: 'Sin stock' }));

      const result = await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.CANCELADO, rejectionReason: 'Sin stock' },
        'u1', 'Admin',
      );
      expect(result.status).toBe(OrderStatus.CANCELADO);
    });

    it('Cancelar desde Entregado: lanza BadRequestException (estado final)', async () => {
      mockOrderRepo.findOne.mockResolvedValue(makeOrder({ status: OrderStatus.ENTREGADO }));

      await expect(
        service.updateStatus(
          'order-uuid-1', 'company-uuid-1',
          { status: OrderStatus.CANCELADO, rejectionReason: 'Error' },
          'u1', 'Admin',
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('updateStatus() — pedido no encontrado', () => {
    it('lanza NotFoundException si el pedido no existe o no pertenece a la empresa', async () => {
      mockOrderRepo.findOne.mockResolvedValue(null);

      await expect(
        service.updateStatus('no-existe', 'company-uuid-1', { status: OrderStatus.ACEPTADO }, 'u1', 'Admin'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateStatus() — chequeo de propiedad para Logistica (ver ADR-017)', () => {
    it('Logistica marca Entregado su propio pedido asignado: transición válida', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: 'driver-1' }),
      );
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.ENTREGADO, assignedDriverId: 'driver-1' }),
      );

      const result = await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.ENTREGADO },
        'driver-1', 'Repartidor Uno', UserRole.LOGISTICA,
      );
      expect(result.status).toBe(OrderStatus.ENTREGADO);
    });

    it('Logistica intenta marcar Entregado un pedido asignado a otro repartidor: ForbiddenException', async () => {
      mockOrderRepo.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: 'driver-2' }),
      );

      await expect(
        service.updateStatus(
          'order-uuid-1', 'company-uuid-1',
          { status: OrderStatus.ENTREGADO },
          'driver-1', 'Repartidor Uno', UserRole.LOGISTICA,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('Logistica intenta marcar Entregado un pedido sin asignar: ForbiddenException', async () => {
      mockOrderRepo.findOne.mockResolvedValue(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: null }),
      );

      await expect(
        service.updateStatus(
          'order-uuid-1', 'company-uuid-1',
          { status: OrderStatus.ENTREGADO },
          'driver-1', 'Repartidor Uno', UserRole.LOGISTICA,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('Admin marca Entregado un pedido asignado a otro repartidor: override permitido', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: 'driver-2' }),
      );
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.ENTREGADO, assignedDriverId: 'driver-2' }),
      );

      const result = await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.ENTREGADO },
        'admin-1', 'Admin ObraYa', UserRole.ADMIN,
      );
      expect(result.status).toBe(OrderStatus.ENTREGADO);
    });
  });

  describe('claimOrder() — reclamo atómico de un pedido (ver ADR-017)', () => {
    it('reclama un pedido Despachado sin asignar', async () => {
      mockOrderRepo.execute.mockResolvedValueOnce({ affected: 1 });
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO })); // chequeo previo (ADR-028)
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: 'driver-1' }),
      );

      const result = await service.claimOrder('order-uuid-1', 'company-uuid-1', 'driver-1');
      expect(result.assignedDriverId).toBe('driver-1');
    });

    it('el UPDATE no afecta filas porque ya lo tomó otro: ConflictException', async () => {
      mockOrderRepo.execute.mockResolvedValueOnce({ affected: 0 });
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO })); // chequeo previo (ADR-028)
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: 'driver-2' }),
      );

      await expect(
        service.claimOrder('order-uuid-1', 'company-uuid-1', 'driver-1'),
      ).rejects.toThrow(ConflictException);
    });

    it('el pedido no existe: NotFoundException', async () => {
      mockOrderRepo.execute.mockResolvedValueOnce({ affected: 0 });
      mockOrderRepo.findOne.mockResolvedValueOnce(null);

      await expect(
        service.claimOrder('no-existe', 'company-uuid-1', 'driver-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('repartidor marcado no disponible: ForbiddenException, no llega a intentar el UPDATE (ver fase4c-entidad-driver.md)', async () => {
      mockDriversService.isAvailable.mockResolvedValueOnce(false);

      await expect(
        service.claimOrder('order-uuid-1', 'company-uuid-1', 'driver-1'),
      ).rejects.toThrow(ForbiddenException);
      expect(mockOrderRepo.execute).not.toHaveBeenCalled();
    });
  });

  describe('unassignOrder() — liberar un pedido asignado (ver ADR-017)', () => {
    it('Logistica libera su propio pedido', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: 'driver-1' }),
      );

      const result = await service.unassignOrder('order-uuid-1', 'company-uuid-1', 'driver-1', UserRole.LOGISTICA);
      expect(result.assignedDriverId).toBeNull();
      expect(result.assignedAt).toBeNull();
    });

    it('Logistica intenta liberar el pedido de otro repartidor: ForbiddenException', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: 'driver-2' }),
      );

      await expect(
        service.unassignOrder('order-uuid-1', 'company-uuid-1', 'driver-1', UserRole.LOGISTICA),
      ).rejects.toThrow(ForbiddenException);
    });

    it('Admin libera el pedido de cualquier repartidor', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: 'driver-2' }),
      );

      const result = await service.unassignOrder('order-uuid-1', 'company-uuid-1', 'admin-1', UserRole.ADMIN);
      expect(result.assignedDriverId).toBeNull();
    });

    it('pedido no encontrado: NotFoundException', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(null);

      await expect(
        service.unassignOrder('no-existe', 'company-uuid-1', 'driver-1', UserRole.LOGISTICA),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('sendMessage()', () => {
    it('lanza BadRequestException en pedido Entregado', async () => {
      mockOrderRepo.findOne.mockResolvedValue(makeOrder({ status: OrderStatus.ENTREGADO }));

      await expect(
        service.sendMessage('order-uuid-1', 'company-uuid-1', { content: 'Hola' }, 'u1', 'Admin'),
      ).rejects.toThrow(BadRequestException);
    });

    it('lanza BadRequestException en pedido Cancelado', async () => {
      mockOrderRepo.findOne.mockResolvedValue(makeOrder({ status: OrderStatus.CANCELADO }));

      await expect(
        service.sendMessage('order-uuid-1', 'company-uuid-1', { content: 'Hola' }, 'u1', 'Admin'),
      ).rejects.toThrow(BadRequestException);
    });

    it('permite enviar mensaje en pedido Nuevo', async () => {
      mockOrderRepo.findOne.mockResolvedValue(makeOrder({ status: OrderStatus.NUEVO }));
      mockMessageRepo.create.mockReturnValue({ content: 'Hola', sender: MessageSender.COMPANY });
      mockMessageRepo.save.mockResolvedValue({ id: 'msg-1', content: 'Hola', sender: MessageSender.COMPANY });

      const msg = await service.sendMessage(
        'order-uuid-1', 'company-uuid-1',
        { content: 'Hola', isPredefined: false },
        'u1', 'Admin',
      );
      expect(msg.content).toBe('Hola');
      expect(msg.sender).toBe(MessageSender.COMPANY);
    });
  });

  describe('findActiveAssignments() — ver ADR-018, usado por LogisticsService', () => {
    it('devuelve solo los Despachado con assignedDriverId asignado', async () => {
      mockOrderRepo.find.mockResolvedValueOnce([
        makeOrder({ id: 'o1', orderNumber: 'OBY-001', assignedDriverId: 'driver-1' }),
        makeOrder({ id: 'o2', orderNumber: 'OBY-002', assignedDriverId: null }),
      ]);

      const result = await service.findActiveAssignments('company-uuid-1');

      expect(result).toEqual([
        { orderId: 'o1', orderNumber: 'OBY-001', assignedDriverId: 'driver-1', assignedDeliveryId: undefined },
      ]);
      expect(mockOrderRepo.find).toHaveBeenCalledWith({
        where: { companyId: 'company-uuid-1', status: OrderStatus.DESPACHADO },
      });
    });
  });

  describe('updateStatus() — cálculo de ruta con Google Maps al Despachar (ver ADR-027)', () => {
    it('Despachado con ruta calculada: guarda polyline/distancia/duracion en el pedido', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.PREPARACION, deliveryAddress: { street: 'Calle 1', city: 'CABA', province: 'CABA', postalCode: '1000' } }),
      );
      mockCompanyRepo.findOne.mockResolvedValueOnce({ address: 'Av Siempreviva 742, CABA' });
      mockGoogleMapsService.calculateRoute.mockResolvedValueOnce({
        polyline: 'abc123',
        distanceMeters: 5000,
        durationSeconds: 600,
      });
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO }));

      await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.DESPACHADO },
        'user-1', 'Admin',
      );

      expect(mockGoogleMapsService.calculateRoute).toHaveBeenCalledWith('Av Siempreviva 742, CABA', 'Calle 1, CABA, CABA');
      const savedOrder = mockOrderRepo.save.mock.calls[0][0];
      expect(savedOrder.routePolyline).toBe('abc123');
      expect(savedOrder.routeDistanceMeters).toBe(5000);
      expect(savedOrder.routeDurationSeconds).toBe(600);
    });

    it('GoogleMapsService deshabilitado o sin resultado: no bloquea el despacho', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.PREPARACION, deliveryAddress: { street: 'Calle 1', city: 'CABA', province: 'CABA', postalCode: '1000' } }),
      );
      mockCompanyRepo.findOne.mockResolvedValueOnce({ address: 'Av Siempreviva 742, CABA' });
      mockGoogleMapsService.calculateRoute.mockResolvedValueOnce(null);
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO }));

      const result = await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.DESPACHADO },
        'user-1', 'Admin',
      );

      expect(result.status).toBe(OrderStatus.DESPACHADO);
    });

    it('calculateRoute lanza error: no bloquea el despacho (best-effort)', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.PREPARACION, deliveryAddress: { street: 'Calle 1', city: 'CABA', province: 'CABA', postalCode: '1000' } }),
      );
      mockCompanyRepo.findOne.mockResolvedValueOnce({ address: 'Av Siempreviva 742, CABA' });
      mockGoogleMapsService.calculateRoute.mockRejectedValueOnce(new Error('timeout'));
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.DESPACHADO }));

      const result = await service.updateStatus(
        'order-uuid-1', 'company-uuid-1',
        { status: OrderStatus.DESPACHADO },
        'user-1', 'Admin',
      );

      expect(result.status).toBe(OrderStatus.DESPACHADO);
    });
  });

  describe('getTrackingForBuyer() — ver ADR-027/fase4e', () => {
    it('pedido no existe o no es del comprador: NotFoundException', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(null);

      await expect(service.getTrackingForBuyer('order-uuid-1', 'buyer-uuid-1')).rejects.toThrow(NotFoundException);
    });

    it('pedido no esta Despachado: devuelve null', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(makeOrder({ status: OrderStatus.PREPARACION }));

      const result = await service.getTrackingForBuyer('order-uuid-1', 'buyer-uuid-1');

      expect(result).toBeNull();
    });

    it('Despachado sin repartidor asignado: devuelve null', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: null, assignedDeliveryId: null }),
      );

      const result = await service.getTrackingForBuyer('order-uuid-1', 'buyer-uuid-1');

      expect(result).toBeNull();
    });

    it('repartidor asignado sin posicion reportada: devuelve null', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({ status: OrderStatus.DESPACHADO, assignedDriverId: 'driver-1' }),
      );
      mockLogisticsService.getLocationForAssignment.mockResolvedValueOnce(null);

      const result = await service.getTrackingForBuyer('order-uuid-1', 'buyer-uuid-1');

      expect(result).toBeNull();
    });

    it('happy path: devuelve posicion y ruta calculada', async () => {
      mockOrderRepo.findOne.mockResolvedValueOnce(
        makeOrder({
          status: OrderStatus.DESPACHADO,
          assignedDriverId: 'driver-1',
          routePolyline: 'abc123',
          routeDistanceMeters: 5000,
          routeDurationSeconds: 600,
        }),
      );
      mockLogisticsService.getLocationForAssignment.mockResolvedValueOnce({
        lat: -34.6, lng: -58.4, accuracy: 10, recordedAt: new Date('2026-10-07T12:00:00Z'),
      });

      const result = await service.getTrackingForBuyer('order-uuid-1', 'buyer-uuid-1');

      expect(result).toEqual({
        driverLat: -34.6,
        driverLng: -58.4,
        routePolyline: 'abc123',
        routeDistanceMeters: 5000,
        routeDurationSeconds: 600,
      });
      expect(mockLogisticsService.getLocationForAssignment).toHaveBeenCalledWith('driver-1', undefined);
    });
  });
});
