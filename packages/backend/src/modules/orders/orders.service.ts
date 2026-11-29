import {
  Inject,
  forwardRef,
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, Between, ILike, In } from 'typeorm';
import { Order, OrderStatus, PaymentMethod, VALID_TRANSITIONS } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { OrderMessage, MessageSender } from './entities/order-message.entity';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { SendMessageDto } from './dto/send-message.dto';
import { OrderQueryDto } from './dto/order-query.dto';
import { StockService } from '../stock/stock.service';
import { PricesService } from '../prices/prices.service';
import { PriceType } from '../prices/entities/price.entity';
import { Product } from '../products/entities/product.entity';
import { PaymentsService } from '../payments/payments.service';
import { NotificationsService } from '../notifications/notifications.service';
import { EmailService } from '../email/email.service';
import { BuyersService } from '../buyers/buyers.service';
import { AfipService } from '../afip/afip.service';
import { DriversService } from '../logistics/drivers.service';
import { GoogleMapsService } from '../logistics/google-maps.service';
import { LogisticsService } from '../logistics/logistics.service';
import { Company, DeliveryOption, FleetType, normalizePostalCode } from '../users/entities/company.entity';
import { resolveShipping } from './shipping-resolver';
import { GooglePlacesService } from '../geo/google-places.service';
import { GeoArea, GeoPlace, placeInAreas } from '../geo/geo.types';
import { VEHICLE_CAPACITY_KG, LARGE_ORDER_MIN_CAPACITY_KG, canVehicleCarry } from '../logistics/vehicle-capacity';
import { VehicleType } from '../logistics/entities/driver.entity';
import { DeliveriesService } from '../delivery/deliveries.service';
import { DeliveryEarningsService, DeliveryPayQuote } from '../delivery/delivery-earnings.service';
import { DeliveryVerificationService } from '../delivery/delivery-verification.service';
import { DeliveryAlertsService } from '../delivery/delivery-alerts.service';
import { UserRole } from '../users/entities/company-user.entity';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private readonly orderRepo: Repository<Order>,
    @InjectRepository(OrderItem)
    private readonly itemRepo: Repository<OrderItem>,
    @InjectRepository(OrderMessage)
    private readonly messageRepo: Repository<OrderMessage>,
    @InjectRepository(Company)
    private readonly companyRepo: Repository<Company>,
    @InjectRepository(Product)
    private readonly productRepo: Repository<Product>,
    private readonly pricesService: PricesService,
    private readonly deliveriesService: DeliveriesService,
    private readonly deliveryEarnings: DeliveryEarningsService,
    private readonly deliveryVerification: DeliveryVerificationService,
    private readonly deliveryAlerts: DeliveryAlertsService,
    private readonly places: GooglePlacesService,
    private readonly dataSource: DataSource,
    private readonly stockService: StockService,
    private readonly paymentsService: PaymentsService,
    private readonly notificationsService: NotificationsService,
    private readonly emailService: EmailService,
    private readonly buyersService: BuyersService,
    private readonly afipService: AfipService,
    @Inject(forwardRef(() => DriversService))
    private readonly driversService: DriversService,
    private readonly googleMapsService: GoogleMapsService,
    // Ver ADR-027: GoogleMapsService no depende de nada circular (solo
    // ConfigService), pero LogisticsService si -- mismo forwardRef que ya
    // usa DriversService, porque LogisticsModule.forwardRef(OrdersModule)
    // ya cierra el ciclo del otro lado.
    @Inject(forwardRef(() => LogisticsService))
    private readonly logisticsService: LogisticsService,
  ) {}

  private generateOrderNumber(): string {
    const ts = Date.now().toString(36).toUpperCase();
    const rand = Math.random().toString(36).substring(2, 5).toUpperCase();
    return `OBY-${ts}-${rand}`;
  }

  // Comprador y delivery independiente no deben ver el desglose financiero
  // interno de ObraYa (comisión propia, fee de MP, neto que recibe la
  // empresa) — solo el backoffice del fabricante lo necesita.
  private hideFinancials(order: Order): Order {
    const {
      platformCommissionAmount,
      mpFeeAmount,
      netAmountToCompany,
      deliveryEarningAmount,
      deliveryPlatformFeeAmount,
      ...rest
    } = order;
    return rest as Order;
  }

  private hideFinancialsAll(orders: Order[]): Order[] {
    return orders.map((o) => this.hideFinancials(o));
  }

  async findAll(companyId: string, query: OrderQueryDto, currentUserId?: string) {
    const qb = this.orderRepo
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.items', 'items')
      .where('order.companyId = :companyId', { companyId });

    if (query.status) qb.andWhere('order.status = :status', { status: query.status });

    // Ver ADR-017: cola de reparto separada en "disponibles" vs "mis pedidos".
    // assignedToMe se resuelve siempre contra el usuario autenticado, nunca
    // contra un id arbitrario recibido por query string.
    if (query.unassigned) {
      qb.andWhere('order.assignedDriverId IS NULL');
      // Ver ADR-028: los pedidos con retiro no se reparten, y el repartidor
      // solo ve lo que su vehículo puede llevar.
      qb.andWhere("(order.fleetType IS NULL OR order.fleetType <> 'retiro_local')");
      if (currentUserId) {
        const { vehicleType } = await this.driversService.getProfile(currentUserId);
        const capacity = vehicleType ? VEHICLE_CAPACITY_KG[vehicleType] : undefined;
        if (capacity !== undefined && Number.isFinite(capacity)) {
          qb.andWhere('COALESCE(order.totalWeightKg, 0) <= :capacity', { capacity });
          if (capacity < LARGE_ORDER_MIN_CAPACITY_KG) qb.andWhere('order.weightIncomplete = false');
        }
      }
    }
    if (query.assignedToMe) qb.andWhere('order.assignedDriverId = :currentUserId', { currentUserId });

    if (query.search) {
      qb.andWhere(
        '(order.orderNumber ILIKE :search OR order.buyerName ILIKE :search OR order.buyerEmail ILIKE :search)',
        { search: `%${query.search}%` },
      );
    }

    if (query.dateFrom) qb.andWhere('order.createdAt >= :dateFrom', { dateFrom: query.dateFrom });
    if (query.dateTo) qb.andWhere('order.createdAt <= :dateTo', { dateTo: query.dateTo + 'T23:59:59' });

    const [orders, total] = await qb
      .orderBy('order.createdAt', 'DESC')
      .skip(((query.page ?? 1) - 1) * (query.limit ?? 20))
      .take(query.limit ?? 20)
      .getManyAndCount();

    return {
      data: orders,
      total,
      page: query.page ?? 1,
      limit: query.limit ?? 20,
      totalPages: Math.ceil(total / (query.limit ?? 20)),
    };
  }

  async findOne(id: string, companyId: string): Promise<Order> {
    const order = await this.orderRepo.findOne({
      where: { id, companyId },
      relations: ['items', 'messages'],
      order: { messages: { createdAt: 'ASC' } },
    });
    if (!order) throw new NotFoundException('Pedido no encontrado');
    return Object.assign(order, { deliveryWarning: await this.computeDeliveryWarning(order) });
  }

  // Ver ADR-028: si un pedido tercerizado no tiene ningún delivery
  // independiente que pueda tomarlo (zona o vehículo), el comercio lo ve en el
  // detalle para resolverlo con su flota propia.
  private async computeDeliveryWarning(order: Order): Promise<string | null> {
    const isTercerizada = !order.fleetType || order.fleetType === FleetType.TERCERIZADA;
    const pending = [OrderStatus.ACEPTADO, OrderStatus.PREPARACION, OrderStatus.DESPACHADO].includes(order.status);
    if (!isTercerizada || !pending || order.assignedDriverId || order.assignedDeliveryId) return null;
    const deliveries = await this.deliveriesService.findActiveAvailable().catch(() => []);
    const eligible = deliveries.filter((d) => this.deliveryIneligibilityReason(order, d) === null);
    if (eligible.length) return null;
    const size = order.weightIncomplete
      ? 'grande (hay productos sin peso cargado)'
      : `de ${Number(order.totalWeightKg ?? 0)} kg`;
    const where = order.deliveryGeo?.areaNames?.[0] ?? `el código postal ${order.deliveryAddress?.postalCode ?? '—'}`;
    return `Ningún repartidor independiente disponible trabaja en ${where} con un vehículo para un pedido ${size}. Podés entregarlo con tu flota propia.`;
  }

  // null = el delivery puede tomar el pedido; si no, el motivo.
  private deliveryIneligibilityReason(
    order: Order,
    delivery: { vehicleType?: VehicleType | null; zipCodes?: string[] | null; areas?: GeoArea[] | null },
  ): string | null {
    if (order.fleetType && order.fleetType !== FleetType.TERCERIZADA) {
      return 'Este pedido no es para repartidores independientes';
    }
    // ADR-028 (rev. 19/11): barrios de Google; los códigos postales quedan
    // como respaldo para pedidos/repartidores anteriores.
    const inAreas = placeInAreas(order.deliveryGeo, delivery.areas);
    const zips = new Set((delivery.zipCodes ?? []).map((z) => normalizePostalCode(z)));
    const inZips = zips.has(normalizePostalCode(order.deliveryAddress?.postalCode));
    if (!inAreas && !inZips) {
      return 'Este pedido no es de tus zonas de trabajo';
    }
    if (!canVehicleCarry(delivery.vehicleType, order)) {
      return 'Tu vehículo no puede llevar este pedido';
    }
    return null;
  }

  async create(companyId: string, buyerId: string, dto: CreateOrderDto): Promise<Order> {
    if (!dto.items?.length) {
      throw new BadRequestException('El pedido debe contener al menos un item');
    }

    const items: OrderItem[] = dto.items.map((item) => {
      const unitPrice = item.unitPrice ?? 0;
      return this.itemRepo.create({
        productId: item.productId,
        variantId: item.variantId,
        productName: item.productName,
        productSku: item.productSku,
        quantity: item.quantity,
        unitPrice,
        subtotal: Math.round(unitPrice * item.quantity),
        discountPercent: item.discountPercent ?? 0,
        notes: item.notes,
      });
    });

    const itemsTotal = items.reduce((sum, item) => sum + Number(item.subtotal), 0);

    // Costo de envío resuelto server-side (ver ADR-012): nunca se confía en
    // un shippingCost enviado por el cliente. Si la empresa no configuró
    // zonas o el código postal no matchea ninguna, el envío queda en 0 y no
    // bloquea la creación del pedido.
    const company = await this.companyRepo.findOne({ where: { id: companyId } });

    // ADR-028 (rev. 19/11): ubicación según Google (placeId del buscador o,
    // si no hay, la dirección en texto). Best-effort: si Google no responde
    // se usan las zonas viejas por código postal.
    const geo = await this.resolveDeliveryGeo(dto.deliveryAddress);
    const deliveryAddress = dto.deliveryAddress
      ? { ...dto.deliveryAddress, postalCode: dto.deliveryAddress.postalCode || geo?.postalCode || '' }
      : dto.deliveryAddress;
    const zone = resolveShipping(company, geo, deliveryAddress?.postalCode);

    // La opción elegida tiene que existir para esa dirección; costo y datos
    // de retiro salen de la configuración del comercio, nunca del cliente.
    let option: DeliveryOption | null = null;
    if (zone?.options.length) {
      if (dto.fleetType) {
        option = zone.options.find((o) => o.type === dto.fleetType) ?? null;
        if (!option) {
          throw new BadRequestException('La opción de envío elegida no está disponible para tu dirección');
        }
      } else if (zone.options.length === 1) {
        option = zone.options[0];
      } else {
        throw new BadRequestException('Elegí una opción de envío');
      }
    }
    const shippingCost = option?.shippingCost ?? 0;
    const totalAmount = itemsTotal + shippingCost;
    const { totalWeightKg, weightIncomplete } = await this.computeOrderWeight(companyId, dto.items);

    // Comisión de ObraYa: % sobre itemsTotal (la venta en sí, sin contar el
    // envío, que es un costo logístico que pasa íntegro al fabricante/flota).
    // Se calcula con el % vigente de la empresa al momento del pedido para
    // que cambios futuros en platformCommissionPercent no afecten pedidos ya creados.
    const commissionPercent = company?.platformCommissionPercent ?? 4;
    const platformCommissionAmount = Math.round((itemsTotal * commissionPercent) / 100);

    // El fee de MercadoPago no se conoce hasta que el webhook confirma el
    // pago; para Efectivo/Transferencia no hay fee y el neto se calcula ya.
    const paymentMethod = dto.paymentMethod ?? PaymentMethod.EFECTIVO;
    const mpFeeAmount = paymentMethod === PaymentMethod.MERCADO_PAGO ? null : 0;
    const netAmountToCompany =
      paymentMethod === PaymentMethod.MERCADO_PAGO ? null : totalAmount - platformCommissionAmount;

    const order = this.orderRepo.create({
      companyId,
      buyerId,
      buyerName: dto.buyerName,
      buyerEmail: dto.buyerEmail,
      buyerPhone: dto.buyerPhone,
      orderNumber: this.generateOrderNumber(),
      status: OrderStatus.NUEVO,
      items,
      totalAmount,
      shippingCost,
      shippingZoneName: zone?.zoneName,
      fleetType: option?.type ?? null,
      pickupInfo:
        option?.type === FleetType.RETIRO_LOCAL
          ? { address: option.pickupAddress ?? null, hours: option.pickupHours ?? null }
          : null,
      totalWeightKg,
      weightIncomplete,
      currency: 'ARS',
      notes: dto.notes,
      deliveryAddress,
      deliveryGeo: geo
        ? {
            placeId: geo.placeId,
            lat: geo.lat,
            lng: geo.lng,
            areaNames: geo.areaNames,
            province: geo.province,
            postalCode: geo.postalCode,
            distanceKm: zone?.distanceKm ?? null,
          }
        : null,
      paymentMethod,
      platformCommissionAmount,
      mpFeeAmount,
      netAmountToCompany,
    });

    const saved = await this.orderRepo.save(order);

    // Ver ADR-007: con Mercado Pago generamos la preferencia de pago recién
    // creado el pedido y guardamos el link de pago para que el comprador lo use.
    if (saved.paymentMethod === PaymentMethod.MERCADO_PAGO) {
      try {
        const preference = await this.paymentsService.createPreference({
          id: saved.id,
          orderNumber: saved.orderNumber,
          items: [
            ...saved.items.map((item) => ({
              name: item.productName,
              qty: item.quantity,
              price: item.unitPrice,
            })),
            ...(saved.shippingCost > 0
              ? [{ name: `Envío${saved.shippingZoneName ? ` (${saved.shippingZoneName})` : ''}`, qty: 1, price: saved.shippingCost }]
              : []),
          ],
          payerEmail: saved.buyerEmail,
        });
        saved.mpPreferenceId = preference.preferenceId;
        saved.paymentUrl = preference.initPoint;
        await this.orderRepo.save(saved);
      } catch (err) {
        // No bloqueamos la creación del pedido si Mercado Pago falla; el fabricante
        // y el comprador pueden coordinar el pago por otro medio.
        this.logger.warn(`No se pudo crear la preferencia de MP para ${saved.orderNumber}: ${(err as Error).message}`);
      }
    }

    // ADR-028 / bug #11: comprobante de compra por mail (best-effort).
    this.notifyBuyer(saved, OrderStatus.NUEVO);

    return saved;
  }

  // Ver ADR-006: el comprador crea el pedido para el fabricante indicado en
  // dto.companyId (el carrito ya viene agrupado por companyId desde el frontend).
  async createForBuyer(buyerId: string, dto: CreateOrderDto): Promise<Order> {
    const items = await this.priceItemsServerSide(dto.companyId, dto.items ?? []);
    const order = await this.create(dto.companyId, buyerId, { ...dto, items });
    return this.hideFinancials(order);
  }

  private async resolveDeliveryGeo(address: CreateOrderDto['deliveryAddress'] | undefined): Promise<GeoPlace | null> {
    if (!address || !this.places.isEnabled()) return null;
    try {
      if (address.placeId) return await this.places.getPlace(address.placeId);
      const text = [address.street, address.city, address.province].filter(Boolean).join(', ');
      return text ? await this.places.geocodeText(text) : null;
    } catch (err) {
      this.logger.warn(`No se pudo ubicar la dirección con Google: ${(err as Error).message}`);
      return null;
    }
  }

  // Ver ADR-028: peso total del pedido = Σ peso por unidad × cantidad. Si
  // algún producto no tiene peso cargado, weightIncomplete = true (el pedido
  // se trata como grande al asignar repartidor).
  private async computeOrderWeight(
    companyId: string,
    items: CreateOrderDto['items'],
  ): Promise<{ totalWeightKg: number; weightIncomplete: boolean }> {
    const ids = [...new Set((items ?? []).map((i) => i.productId).filter(Boolean))];
    const products = ids.length
      ? await this.productRepo.find({ where: { id: In(ids), companyId }, select: ['id', 'weightKg'] })
      : [];
    const weights = new Map(products.map((p) => [p.id, p.weightKg]));
    let total = 0;
    let incomplete = false;
    for (const item of items ?? []) {
      const w = weights.get(item.productId);
      if (w == null || !(Number(w) > 0)) {
        incomplete = true;
        continue;
      }
      total += Number(w) * Number(item.quantity);
    }
    return { totalWeightKg: Math.round(total * 1000) / 1000, weightIncomplete: incomplete };
  }

  // SEGURIDAD (19/11/2026): antes se usaba el unitPrice que mandaba el
  // navegador, así que un comprador podía pagar el precio que quisiera (y
  // pedir productos de otra empresa). Ahora precio, descuento, nombre y SKU
  // salen de la base: producto activo de esa empresa + PricesService.resolve
  // (B2C, con descuentos por volumen/promos vigentes). Lo que mande el cliente
  // en esos campos se ignora.
  private async priceItemsServerSide(
    companyId: string,
    items: CreateOrderDto['items'],
  ): Promise<CreateOrderDto['items']> {
    if (!items.length) return items;
    const ids = [...new Set(items.map((i) => i.productId))];
    const products = await this.productRepo.find({
      where: { id: In(ids), companyId, isActive: true },
      relations: ['variants'],
    });
    const byId = new Map(products.map((p) => [p.id, p]));

    const priced: CreateOrderDto['items'] = [];
    for (const item of items) {
      const product = byId.get(item.productId);
      if (!product) {
        throw new BadRequestException(`El producto "${item.productName ?? item.productId}" ya no está disponible`);
      }
      const variant = item.variantId ? product.variants?.find((v) => v.id === item.variantId) : undefined;
      if (item.variantId && !variant) {
        throw new BadRequestException(`La variante elegida de "${product.name}" ya no está disponible`);
      }
      const resolved = await this.pricesService.resolve(product.id, PriceType.B2C, item.quantity, item.variantId);
      if (!resolved) {
        throw new BadRequestException(`"${product.name}" no tiene precio cargado`);
      }
      priced.push({
        ...item,
        productName: variant ? `${product.name} - ${variant.name}` : product.name,
        productSku: variant?.skuVariant || product.sku || undefined,
        unitPrice: resolved.finalPrice,
        discountPercent: resolved.discountPercent,
      });
    }
    return priced;
  }

  async findAllForBuyer(buyerId: string): Promise<Order[]> {
    const orders = await this.orderRepo.find({
      where: { buyerId },
      relations: ['items'],
      order: { createdAt: 'DESC' },
    });
    return this.hideFinancialsAll(orders);
  }

  async findOneForBuyer(id: string, buyerId: string): Promise<Order> {
    const order = await this.orderRepo.findOne({
      where: { id, buyerId },
      relations: ['items', 'messages'],
      order: { messages: { createdAt: 'ASC' } },
    });
    if (!order) throw new NotFoundException('Pedido no encontrado');
    return this.hideFinancials(order);
  }

  // Ver ADR-027 / fase4e: tracking en tiempo real para el comprador, que
  // ADR-018 habia dejado explicitamente fuera de alcance. Devuelve null
  // (no 404 -- eso lo decide el controller) si el pedido todavia no esta
  // Despachado, no tiene repartidor asignado, o el repartidor asignado aun
  // no reporto ninguna posicion -- en todos esos casos el frontend cae al
  // stepper textual existente, sin mapa.
  async getTrackingForBuyer(
    id: string,
    buyerId: string,
  ): Promise<{
    driverLat: number;
    driverLng: number;
    routePolyline: string | null;
    routeDistanceMeters: number | null;
    routeDurationSeconds: number | null;
  } | null> {
    const order = await this.orderRepo.findOne({ where: { id, buyerId } });
    if (!order) throw new NotFoundException('Pedido no encontrado');

    if (order.status !== OrderStatus.DESPACHADO) return null;
    if (!order.assignedDriverId && !order.assignedDeliveryId) return null;

    const location = await this.logisticsService.getLocationForAssignment(
      order.assignedDriverId,
      order.assignedDeliveryId,
    );
    if (!location) return null;

    return {
      driverLat: location.lat,
      driverLng: location.lng,
      routePolyline: order.routePolyline,
      routeDistanceMeters: order.routeDistanceMeters,
      routeDurationSeconds: order.routeDurationSeconds,
    };
  }

  // Ver ADR-017: reclama un pedido Despachado sin repartidor asignado. Update
  // atómico y condicional (no read-then-write) para que dos repartidores que
  // intenten tomar el mismo pedido a la vez no puedan asignárselo ambos: solo
  // uno de los dos UPDATE afecta una fila, el otro recibe affected = 0.
  async claimOrder(id: string, companyId: string, userId: string): Promise<Order> {
    // Ver fase4c-entidad-driver.md: un repartidor que se marcó no disponible
    // no puede reclamar pedidos nuevos (sí puede seguir liberando/entregando
    // los que ya tenía, eso no se chequea acá).
    if (!(await this.driversService.isAvailable(userId))) {
      throw new ForbiddenException('Marcate disponible para tomar pedidos antes de reclamar uno');
    }

    // ADR-028: retiro no se reparte; el vehículo tiene que poder llevarlo.
    const target = await this.orderRepo.findOne({ where: { id, companyId } });
    if (!target) throw new NotFoundException('Pedido no encontrado');
    if (target.fleetType === FleetType.RETIRO_LOCAL) {
      throw new BadRequestException('Este pedido es con retiro en el local, no se reparte');
    }
    const { vehicleType } = await this.driversService.getProfile(userId);
    if (!canVehicleCarry(vehicleType, target)) {
      throw new ForbiddenException('Tu vehículo no puede llevar este pedido');
    }

    const result = await this.orderRepo
      .createQueryBuilder()
      .update(Order)
      .set({ assignedDriverId: userId, assignedAt: () => 'now()' })
      // Ver ADR-026: "assigned_delivery_id IS NULL" evita que un repartidor
      // interno tome un pedido que ya se llevó un delivery independiente
      // (que reclama marketplace-wide, sin el filtro de company_id de acá).
      .where(
        'id = :id AND company_id = :companyId AND status = :status AND assigned_driver_id IS NULL AND assigned_delivery_id IS NULL',
        {
          id,
          companyId,
          status: OrderStatus.DESPACHADO,
        },
      )
      .execute();

    if (!result.affected) {
      const exists = await this.orderRepo.findOne({ where: { id, companyId } });
      if (!exists) throw new NotFoundException('Pedido no encontrado');
      throw new ConflictException('Este pedido ya fue tomado por otro repartidor');
    }

    return this.orderRepo.findOne({ where: { id, companyId }, relations: ['items'] }) as Promise<Order>;
  }

  // Ver ADR-026: pedidos Despachados disponibles para CUALQUIER delivery
  // independiente del marketplace (sin filtro de company_id, a diferencia
  // de claimOrder/findAll que son siempre de una sola empresa).
  // ADR-028: solo pedidos tercerizados (o anteriores a ADR-028) de sus zonas
  // y que su vehículo pueda llevar.
  async findAvailableForDelivery(deliveryId: string): Promise<Order[]> {
    const delivery = await this.deliveriesService.findById(deliveryId);
    if (!delivery?.areas?.length && !delivery?.zipCodes?.length) return [];
    // ADR-030: sin verificación aprobada (o con licencia/seguro vencidos) no ve pedidos.
    if (await this.deliveryVerification.orderBlockReason(deliveryId)) return [];
    const orders = await this.orderRepo
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.items', 'items')
      .where('order.status = :status', { status: OrderStatus.DESPACHADO })
      .andWhere('order.assignedDriverId IS NULL AND order.assignedDeliveryId IS NULL')
      .andWhere("(order.fleetType IS NULL OR order.fleetType = 'tercerizada')")
      .orderBy('order.createdAt', 'ASC')
      .getMany();
    return orders
      .filter((o) => this.deliveryIneligibilityReason(o, delivery) === null)
      .map((o) => this.withDeliveryPay(o));
  }

  // ADR-029: el repartidor ve cuánto gana y cuánto efectivo cobra antes de
  // tomar el pedido. En pedidos ya entregados se usa la foto guardada.
  private withDeliveryPay(order: Order): Order & { deliveryPay: DeliveryPayQuote } {
    const quote = this.deliveryEarnings.quote(order);
    const deliveryPay =
      order.deliveryEarningAmount != null
        ? {
            ...quote,
            earning: Number(order.deliveryEarningAmount),
            platformFee: Number(order.deliveryPlatformFeeAmount ?? 0),
          }
        : quote;
    return { ...this.hideFinancials(order), deliveryPay };
  }

  async findAllForDelivery(deliveryId: string): Promise<Order[]> {
    const orders = await this.orderRepo.find({
      where: { assignedDeliveryId: deliveryId },
      relations: ['items'],
      order: { assignedDeliveryAt: 'DESC' },
    });
    return orders.map((o) => this.withDeliveryPay(o));
  }

  // Mismo patrón de UPDATE atómico condicional que claimOrder, pero sin
  // scope de empresa (ver ADR-026): un delivery independiente puede
  // reclamar el pedido de cualquier fabricante.
  async claimOrderForDelivery(id: string, deliveryId: string): Promise<Order> {
    // ADR-028: mismas reglas que el listado (no alcanza con esconderlo).
    const [order, delivery] = await Promise.all([
      this.orderRepo.findOne({ where: { id } }),
      this.deliveriesService.findById(deliveryId),
    ]);
    if (!order) throw new NotFoundException('Pedido no encontrado');
    // ADR-030: el bloqueo por verificación va en el servidor, no solo en la UI.
    const blocked = await this.deliveryVerification.orderBlockReason(deliveryId);
    if (blocked) throw new ForbiddenException(blocked);
    const reason = this.deliveryIneligibilityReason(order, delivery ?? {});
    if (reason) throw new ForbiddenException(reason);

    const result = await this.orderRepo
      .createQueryBuilder()
      .update(Order)
      .set({ assignedDeliveryId: deliveryId, assignedDeliveryAt: () => 'now()' })
      .where(
        'id = :id AND status = :status AND assigned_driver_id IS NULL AND assigned_delivery_id IS NULL',
        { id, status: OrderStatus.DESPACHADO },
      )
      .execute();

    if (!result.affected) {
      const exists = await this.orderRepo.findOne({ where: { id } });
      if (!exists) throw new NotFoundException('Pedido no encontrado');
      throw new ConflictException('Este pedido ya fue tomado por otro repartidor');
    }

    const claimed = await this.orderRepo.findOne({ where: { id }, relations: ['items'] });
    return this.hideFinancials(claimed as Order);
  }

  async unassignOrderForDelivery(id: string, deliveryId: string): Promise<Order> {
    const order = await this.orderRepo.findOne({ where: { id } });
    if (!order) throw new NotFoundException('Pedido no encontrado');

    if (order.assignedDeliveryId !== deliveryId) {
      throw new ForbiddenException('Este pedido esta asignado a otro repartidor');
    }

    order.assignedDeliveryId = null;
    order.assignedDeliveryAt = null;
    const saved = await this.orderRepo.save(order);
    // ADR-031: vuelve a estar disponible, se avisa a los demás (no al que lo soltó).
    this.notifyDeliveriesAboutOrder(saved, deliveryId);
    return this.hideFinancials(saved);
  }

  // ADR-031: avisa a los repartidores independientes que pueden tomar este
  // pedido -- mismo filtro que findAvailableForDelivery (zona, vehículo,
  // verificación) más estar conectados. En segundo plano: nunca bloquea ni
  // hace fallar el cambio de estado.
  notifyDeliveriesAboutOrder(order: Order, exceptDeliveryId?: string): void {
    if (order.status !== OrderStatus.DESPACHADO) return;
    if (order.assignedDriverId || order.assignedDeliveryId) return;
    if (order.fleetType && order.fleetType !== FleetType.TERCERIZADA) return;

    (async () => {
      const candidates = await this.deliveriesService.findActiveAvailable();
      const eligible: string[] = [];
      for (const d of candidates) {
        if (d.id === exceptDeliveryId) continue;
        if (this.deliveryIneligibilityReason(order, d) !== null) continue;
        if (await this.deliveryVerification.orderBlockReason(d.id)) continue;
        eligible.push(d.id);
      }
      if (!eligible.length) return;
      await this.deliveryAlerts.notifyNewOrder(eligible, {
        orderId: order.id,
        area: order.deliveryGeo?.areaNames?.[0] || order.shippingZoneName || 'tu zona',
        earning: this.deliveryEarnings.quote(order).earning,
        weightLabel: order.weightIncomplete ? 'pedido grande' : `${Number(order.totalWeightKg ?? 0)} kg`,
      });
    })().catch((err) => this.logger.warn(`No se pudo avisar a repartidores del pedido ${order.id}: ${(err as Error).message}`));
  }

  // Marca Entregado un pedido reclamado por un delivery independiente.
  // Reusa la misma validación de transición que updateStatus, pero sin
  // companyId (el delivery no pertenece a ninguna empresa, ver ADR-026).
  async markDeliveredByDelivery(id: string, deliveryId: string, deliveryName: string): Promise<Order> {
    const order = await this.orderRepo.findOne({ where: { id }, relations: ['items'] });
    if (!order) throw new NotFoundException('Pedido no encontrado');

    if (order.assignedDeliveryId !== deliveryId) {
      throw new ForbiddenException('Este pedido esta asignado a otro repartidor');
    }

    const validNext = VALID_TRANSITIONS[order.status];
    if (!validNext.includes(OrderStatus.ENTREGADO)) {
      throw new BadRequestException(
        `No se puede pasar de "${order.status}" a "${OrderStatus.ENTREGADO}"`,
      );
    }

    order.status = OrderStatus.ENTREGADO;
    order.actualDeliveryDate = new Date();

    // ADR-029: ganancia del repartidor (foto en el pedido + libro). El envío
    // deja de ser del comercio: lo cobra el repartidor (y la comisión de
    // ObraYa sobre el envío, si hay).
    const quote = this.deliveryEarnings.quote(order);
    order.deliveryEarningAmount = quote.earning;
    order.deliveryPlatformFeeAmount = quote.platformFee;
    if (order.netAmountToCompany != null) {
      order.netAmountToCompany = this.netAmountToCompany(order, Number(order.mpFeeAmount ?? 0));
    }
    const saved = await this.dataSource.transaction(async (manager) => {
      const result = await manager.save(order);
      await this.deliveryEarnings.recordDelivered(manager, order, deliveryId, quote);
      return result;
    });

    // Ver updateStatus: ahi se genera un mensaje de sistema por cada cambio
    // de estado, pero este metodo (flujo de delivery independiente, ADR-026)
    // no pasaba por esa transaccion y se habia quedado sin el suyo -- bug
    // encontrado por QA (el pedido quedaba "Entregado" sin avisarle nada al
    // comprador en el chat del pedido).
    await this.messageRepo.save(
      this.messageRepo.create({
        orderId: id,
        sender: MessageSender.SYSTEM,
        senderId: deliveryId,
        senderName: deliveryName,
        content: `Estado actualizado a: ${OrderStatus.ENTREGADO}`,
        isPredefined: false,
      }),
    );

    // Antes este flujo no avisaba al comprador ni por push ni por mail.
    this.notifyBuyer(saved, OrderStatus.ENTREGADO);

    return this.withDeliveryPay(saved);
  }

  // Lo que le queda al comercio (ADR-029): total − comisión − fee MP y, si lo
  // entregó un repartidor independiente, menos el envío.
  netAmountToCompany(
    order: Pick<Order, 'totalAmount' | 'platformCommissionAmount' | 'shippingCost' | 'deliveryEarningAmount'>,
    mpFeeAmount: number,
  ): number {
    const shippingToDelivery = order.deliveryEarningAmount != null ? Number(order.shippingCost ?? 0) : 0;
    return Number(order.totalAmount) - Number(order.platformCommissionAmount) - mpFeeAmount - shippingToDelivery;
  }

  // Push + email al comprador en cada cambio de estado (ver ADR-011).
  // Best-effort y sin await: nunca bloquea ni hace fallar el cambio de estado.
  // El mail lleva el detalle del pedido (bug #10 de QA del 18/11).
  private notifyBuyer(order: Order, status: OrderStatus): void {
    Promise.all([
      this.buyersService.findById(order.buyerId),
      this.companyRepo.findOne({ where: { id: order.companyId } }).catch(() => null),
    ])
      .then(([buyer, company]) => {
        this.notificationsService.notifyOrderStatus(buyer?.fcmToken, order.orderNumber, status, {
          pickup: order.fleetType === FleetType.RETIRO_LOCAL,
        });
        const to = buyer?.email || order.buyerEmail;
        if (!to) return;
        return this.emailService.sendOrderStatusEmail(to, {
          orderId: order.id,
          orderNumber: order.orderNumber,
          status,
          buyerFirstName: buyer?.firstName ?? order.buyerName?.split(' ')[0] ?? null,
          companyName: company?.razonSocial || null,
          items: (order.items ?? []).map((i) => ({
            productName: i.productName,
            quantity: i.quantity,
            subtotal: i.subtotal,
          })),
          shippingCost: order.shippingCost,
          totalAmount: order.totalAmount,
          deliveryAddress: order.deliveryAddress,
          date: status === OrderStatus.ENTREGADO && order.actualDeliveryDate ? order.actualDeliveryDate : new Date(),
          rejectionReason: order.rejectionReason,
          fleetType: order.fleetType,
          pickupInfo: order.pickupInfo,
          paymentMethod: order.paymentMethod,
          invoice: order.afipInvoiceNumber
            ? { type: order.afipInvoiceType, number: order.afipInvoiceNumber, cae: order.afipCae }
            : null,
        });
      })
      .catch((err) => this.logger.warn(`No se pudo notificar al comprador ${order.buyerId}: ${(err as Error).message}`));
  }

  // Ver ADR-018 (extendido en ADR-027/fase4e): usado por LogisticsService
  // para saber que repartidores tienen un pedido activo asignado en este
  // momento, sin que el modulo de logistica acceda directamente al
  // repositorio de Order (comunicacion entre modulos via inyeccion de
  // dependencias, ver CLAUDE.md). Incluye tanto repartidor interno
  // (assignedDriverId) como delivery independiente (assignedDeliveryId,
  // ADR-026) -- un pedido tiene a lo sumo uno de los dos.
  async findActiveAssignments(
    companyId: string,
  ): Promise<{ orderId: string; orderNumber: string; assignedDriverId: string | null; assignedDeliveryId: string | null }[]> {
    const orders = await this.orderRepo.find({
      where: { companyId, status: OrderStatus.DESPACHADO },
    });
    return orders
      .filter((o) => !!o.assignedDriverId || !!o.assignedDeliveryId)
      .map((o) => ({
        orderId: o.id,
        orderNumber: o.orderNumber,
        assignedDriverId: o.assignedDriverId,
        assignedDeliveryId: o.assignedDeliveryId,
      }));
  }

  // Libera un pedido asignado sin cambiar su status. Logistica solo puede
  // liberar los suyos; Admin puede destrabar cualquiera (override manual).
  async unassignOrder(id: string, companyId: string, userId: string, userRole: UserRole): Promise<Order> {
    const order = await this.orderRepo.findOne({ where: { id, companyId } });
    if (!order) throw new NotFoundException('Pedido no encontrado');

    if (userRole === UserRole.LOGISTICA && order.assignedDriverId !== userId) {
      throw new ForbiddenException('Este pedido esta asignado a otro repartidor');
    }

    order.assignedDriverId = null;
    order.assignedAt = null;
    return this.orderRepo.save(order);
  }

  async updateStatus(
    id: string,
    companyId: string,
    dto: UpdateOrderStatusDto,
    userId: string,
    userName: string,
    userRole?: UserRole,
  ): Promise<Order> {
    const result = await this.dataSource.transaction(async (manager) => {
      const orderRepo = manager.getRepository(Order);
      const messageRepo = manager.getRepository(OrderMessage);

      const order = await orderRepo.findOne({
        where: { id, companyId },
        relations: ['items'],
      });
      if (!order) throw new NotFoundException('Pedido no encontrado');

      // Ver ADR-017: un repartidor (Logistica) solo puede marcar como
      // entregado un pedido que el mismo reclamó. Admin/Vendedor mantienen
      // el comportamiento previo (override), no participan del flujo de
      // asignación.
      if (
        dto.status === OrderStatus.ENTREGADO &&
        userRole === UserRole.LOGISTICA &&
        order.assignedDriverId !== userId
      ) {
        throw new ForbiddenException('Este pedido esta asignado a otro repartidor');
      }

      // Validar transición
      const validNext = VALID_TRANSITIONS[order.status];
      if (!validNext.includes(dto.status)) {
        throw new BadRequestException(
          `No se puede pasar de "${order.status}" a "${dto.status}". Transiciones válidas: ${validNext.join(', ') || 'ninguna'}`,
        );
      }

      // Cancelación requiere motivo
      if (dto.status === OrderStatus.CANCELADO && !dto.rejectionReason) {
        throw new BadRequestException('El motivo de cancelación es obligatorio');
      }

      // Stock (ver StockService.applyOrderMovement): Aceptado reserva,
      // Despachado descuenta, Cancelado después de Aceptado libera la reserva.
      // Misma transacción que el cambio de estado.
      const stockKind =
        dto.status === OrderStatus.ACEPTADO
          ? 'reserve'
          : dto.status === OrderStatus.DESPACHADO
            ? 'consume'
            : dto.status === OrderStatus.CANCELADO && order.status !== OrderStatus.NUEVO
              ? 'release'
              : null;
      if (stockKind) {
        await this.stockService.applyOrderMovement(
          manager,
          stockKind,
          order.items ?? [],
          { id: order.id, orderNumber: order.orderNumber },
          userId,
        );
      }

      // Al entregar: registrar fecha real
      if (dto.status === OrderStatus.ENTREGADO) {
        order.actualDeliveryDate = new Date();
      }

      if (dto.scheduledDeliveryDate) {
        order.scheduledDeliveryDate = new Date(dto.scheduledDeliveryDate);
      }

      order.status = dto.status;
      if (dto.rejectionReason) order.rejectionReason = dto.rejectionReason;

      // Al despachar: emitir factura electrónica AFIP (ver ADR-010). Es el
      // estado más cercano al movimiento real de la mercadería y solo
      // transiciona a Entregado, así que no hay riesgo de tener que anular
      // la factura por una cancelación posterior. Best-effort: si AFIP no
      // está configurado o falla, no bloquea el cambio de estado del pedido.
      if (dto.status === OrderStatus.DESPACHADO) {
        const company = await manager.getRepository(Company).findOne({ where: { id: companyId } });

        try {
          const invoice = company ? await this.afipService.createInvoice({ order, company }) : null;
          if (invoice) {
            order.afipCae = invoice.cae;
            order.afipCaeExpiration = invoice.caeExpiration;
            order.afipInvoiceNumber = invoice.invoiceNumber;
            order.afipInvoiceType = invoice.invoiceType;
            order.afipStatus = 'emitida';
          }
        } catch (err) {
          order.afipStatus = 'error';
          this.logger.warn(`No se pudo emitir factura AFIP para ${order.orderNumber}: ${(err as Error).message}`);
        }

        // Ruta de Google Maps para tracking (ver ADR-027 /
        // fase4e-tracking-google-maps.md). Origen y destino se pasan como
        // texto libre -- Directions API geocodea internamente, no hace
        // falta agregar Geocoding API aparte. Se calcula UNA sola vez (no
        // se recalcula en cada poll de posicion) para no multiplicar el
        // costo por el polling. Best-effort: si falla, el pedido se
        // despacha igual, solo sin ruta dibujada.
        try {
          const destination = order.deliveryAddress
            ? [order.deliveryAddress.street, order.deliveryAddress.city, order.deliveryAddress.province]
                .filter(Boolean)
                .join(', ')
            : null;
          const route =
            company?.address && destination
              ? await this.googleMapsService.calculateRoute(company.address, destination)
              : null;
          if (route) {
            order.routePolyline = route.polyline;
            order.routeDistanceMeters = route.distanceMeters;
            order.routeDurationSeconds = route.durationSeconds;
            order.routeCalculatedAt = new Date();
          }
        } catch (err) {
          this.logger.warn(
            `No se pudo calcular la ruta de Google Maps para ${order.orderNumber}: ${(err as Error).message}`,
          );
        }
      }

      await orderRepo.save(order);

      // Mensaje de sistema automático con el cambio de estado
      const systemMsg = dto.status === OrderStatus.CANCELADO
        ? `Pedido cancelado. Motivo: ${dto.rejectionReason}`
        : `Estado actualizado a: ${dto.status}`;

      await messageRepo.save(
        messageRepo.create({
          orderId: id,
          sender: MessageSender.SYSTEM,
          senderId: userId,
          senderName: userName,
          content: systemMsg,
          isPredefined: false,
        }),
      );

      const updated = await orderRepo.findOne({ where: { id }, relations: ['items', 'messages'] }) as Order;

      this.notifyBuyer(updated, dto.status);

      return updated;
    });

    // ADR-031: después del commit, para que el pedido ya figure disponible
    // cuando el repartidor abre el aviso.
    if (dto.status === OrderStatus.DESPACHADO) this.notifyDeliveriesAboutOrder(result);
    return result;
  }

  async sendMessage(
    id: string,
    companyId: string,
    dto: SendMessageDto,
    userId: string,
    userName: string,
  ): Promise<OrderMessage> {
    const order = await this.orderRepo.findOne({ where: { id, companyId } });
    if (!order) throw new NotFoundException('Pedido no encontrado');

    if (order.status === OrderStatus.ENTREGADO || order.status === OrderStatus.CANCELADO) {
      throw new BadRequestException('No se pueden enviar mensajes en pedidos finalizados');
    }

    return this.messageRepo.save(
      this.messageRepo.create({
        orderId: id,
        sender: MessageSender.COMPANY,
        senderId: userId,
        senderName: userName,
        content: dto.content,
        isPredefined: dto.isPredefined ?? false,
      }),
    );
  }

  // Resumen para dashboard — usado por DashboardService
  async getSummary(companyId: string, from: Date, to: Date) {
    const orders = await this.orderRepo
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.items', 'items')
      .where('order.companyId = :companyId', { companyId })
      .andWhere('order.status != :cancelled', { cancelled: OrderStatus.CANCELADO })
      .andWhere('order.createdAt BETWEEN :from AND :to', { from, to })
      .getMany();

    const totalRevenue = orders.reduce((sum, o) => sum + Number(o.totalAmount), 0);
    const avgTicket = orders.length ? Math.round(totalRevenue / orders.length) : 0;

    // Top 10 productos por cantidad vendida
    const productMap = new Map<string, { name: string; quantity: number; revenue: number }>();
    for (const order of orders) {
      for (const item of order.items) {
        const existing = productMap.get(item.productId) ?? { name: item.productName, quantity: 0, revenue: 0 };
        existing.quantity += item.quantity;
        existing.revenue += Number(item.subtotal);
        productMap.set(item.productId, existing);
      }
    }
    const topProducts = [...productMap.entries()]
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 10)
      .map(([productId, data]) => ({ productId, ...data }));

    return {
      totalOrders: orders.length,
      totalRevenue,
      avgTicket,
      topProducts,
      byStatus: {
        nuevo: orders.filter((o) => o.status === OrderStatus.NUEVO).length,
        aceptado: orders.filter((o) => o.status === OrderStatus.ACEPTADO).length,
        preparacion: orders.filter((o) => o.status === OrderStatus.PREPARACION).length,
        despachado: orders.filter((o) => o.status === OrderStatus.DESPACHADO).length,
        entregado: orders.filter((o) => o.status === OrderStatus.ENTREGADO).length,
      },
    };
  }
}
