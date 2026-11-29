import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, Not, Repository } from 'typeorm';
import { Order, OrderStatus } from './entities/order.entity';
import { DeliveryOffer, DeliveryOfferStatus } from './entities/delivery-offer.entity';
import { Company, FleetType } from '../users/entities/company.entity';
import { DeliveryLocation } from '../delivery/entities/delivery-location.entity';
import { DeliveriesService } from '../delivery/deliveries.service';
import { DeliveryVerificationService } from '../delivery/delivery-verification.service';
import { DeliveryAlertsService, NewOrderAlert } from '../delivery/delivery-alerts.service';
import { DeliveryEarningsService } from '../delivery/delivery-earnings.service';
import { distanceKm } from '../geo/geo.types';
import { deliveryIneligibilityReason } from './delivery-eligibility';

const FRESH_LOCATION_MS = 10 * 60 * 1000;
const SWEEP_INTERVAL_MS = 5000;

interface Candidate {
  id: string;
  hasFreshLocation: boolean;
  distanceMeters: number | null;
  hasPush: boolean;
  lastAssignedAt: number; // 0 = nunca
}

// Ver ADR-033: asignación automática. Le ofrece el pedido a un repartidor
// por vez (el más cercano con la app abierta primero) y, si no acepta a
// tiempo, al siguiente. Después de N ofertas, o si no hay a quién, avisa a
// todos los elegibles (modo de ADR-031). Todo best-effort: nunca rompe el
// cambio de estado del pedido.
@Injectable()
export class DeliveryDispatchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DeliveryDispatchService.name);
  private sweepTimer?: NodeJS.Timeout;

  constructor(
    @InjectRepository(Order) private readonly orderRepo: Repository<Order>,
    @InjectRepository(DeliveryOffer) private readonly offerRepo: Repository<DeliveryOffer>,
    @InjectRepository(DeliveryLocation) private readonly locationRepo: Repository<DeliveryLocation>,
    @InjectRepository(Company) private readonly companyRepo: Repository<Company>,
    private readonly deliveriesService: DeliveriesService,
    private readonly verification: DeliveryVerificationService,
    private readonly alerts: DeliveryAlertsService,
    private readonly earnings: DeliveryEarningsService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    if (!this.enabled() || process.env.NODE_ENV === 'test') return;
    this.sweepTimer = setInterval(() => {
      this.sweepExpired().catch((err) => this.logger.warn(`Barrido de ofertas falló: ${(err as Error).message}`));
    }, SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  enabled(): boolean {
    return (this.config.get<string>('AUTO_ASSIGN_ENABLED') ?? 'true') !== 'false';
  }

  offerSeconds(): number {
    const n = Number(this.config.get<string>('AUTO_ASSIGN_OFFER_SECONDS') ?? 60);
    return Number.isFinite(n) ? Math.min(300, Math.max(15, Math.round(n))) : 60;
  }

  private maxOffers(): number {
    const n = Number(this.config.get<string>('AUTO_ASSIGN_MAX_OFFERS') ?? 5);
    return Number.isFinite(n) ? Math.min(20, Math.max(1, Math.round(n))) : 5;
  }

  // Punto de entrada: un pedido quedó disponible para repartidores
  // independientes. `exclude`: quien lo acaba de soltar.
  async dispatch(order: Order, exclude: string[] = []): Promise<void> {
    if (!this.isDispatchable(order)) return;
    if (!this.enabled()) return this.broadcast(order, exclude);
    return this.offerNext(order.id, exclude);
  }

  private isDispatchable(order: Order | null): order is Order {
    return (
      !!order &&
      order.status === OrderStatus.DESPACHADO &&
      !order.assignedDriverId &&
      !order.assignedDeliveryId &&
      (!order.fleetType || order.fleetType === FleetType.TERCERIZADA)
    );
  }

  // Le ofrece el pedido al mejor candidato que todavía no lo tuvo.
  async offerNext(orderId: string, extraExclude: string[] = [], now = new Date()): Promise<void> {
    const order = await this.orderRepo.findOne({ where: { id: orderId } });
    if (!this.isDispatchable(order)) return;

    const previous = await this.offerRepo.find({ where: { orderId }, select: ['deliveryId', 'status'] });
    if (previous.some((o) => o.status === DeliveryOfferStatus.PENDING)) return; // ya hay una vigente
    const alreadyOffered = previous.map((o) => o.deliveryId);
    if (previous.length >= this.maxOffers()) return this.broadcast(order, extraExclude);

    const ranked = await this.rankedCandidates(order, [...alreadyOffered, ...extraExclude], now);
    if (!ranked.length) return this.broadcast(order, extraExclude);

    const best = ranked[0];
    const seconds = this.offerSeconds();
    try {
      await this.offerRepo.insert({
        orderId,
        deliveryId: best.id,
        status: DeliveryOfferStatus.PENDING,
        distanceMeters: best.distanceMeters,
        expiresAt: new Date(now.getTime() + seconds * 1000),
      });
    } catch {
      // Otro proceso creó la oferta pendiente al mismo tiempo (índice único).
      return;
    }
    await this.alerts.notifyOffer(best.id, { ...this.alertFor(order), seconds });
  }

  // Modo de ADR-031: visible y aviso para todos los elegibles.
  private async broadcast(order: Order, exclude: string[]): Promise<void> {
    const eligible = await this.eligibleIds(order, exclude);
    if (eligible.length) await this.alerts.notifyNewOrder(eligible, this.alertFor(order));
  }

  private alertFor(order: Order): NewOrderAlert {
    return {
      orderId: order.id,
      area: order.deliveryGeo?.areaNames?.[0] || order.shippingZoneName || 'tu zona',
      earning: this.earnings.quote(order).earning,
      weightLabel: order.weightIncomplete ? 'pedido grande' : `${Number(order.totalWeightKg ?? 0)} kg`,
    };
  }

  private async eligibleIds(order: Order, exclude: string[]): Promise<string[]> {
    const skip = new Set(exclude);
    const candidates = await this.deliveriesService.findActiveAvailable();
    const ids: string[] = [];
    for (const d of candidates) {
      if (skip.has(d.id)) continue;
      if (deliveryIneligibilityReason(order, d) !== null) continue;
      if (await this.verification.orderBlockReason(d.id)) continue;
      ids.push(d.id);
    }
    return ids;
  }

  // Orden de ADR-033: app abierta (ubicación fresca) y más cerca del local;
  // después push activo; a igualdad, el que hace más que no recibe pedidos.
  async rankedCandidates(order: Order, exclude: string[], now = new Date()): Promise<Candidate[]> {
    const ids = await this.eligibleIds(order, exclude);
    if (!ids.length) return [];

    const [locations, pushIds, company, lastAssigned] = await Promise.all([
      this.locationRepo.find({ where: { deliveryId: In(ids) } }),
      this.alerts.subscribedDeliveryIds(ids),
      this.companyRepo.findOne({ where: { id: order.companyId }, select: ['id', 'shippingConfig'] }),
      this.orderRepo
        .createQueryBuilder('o')
        .select('o.assigned_delivery_id', 'deliveryId')
        .addSelect('MAX(o.assigned_delivery_at)', 'last')
        .where('o.assigned_delivery_id IN (:...ids)', { ids })
        .groupBy('o.assigned_delivery_id')
        .getRawMany<{ deliveryId: string; last: string }>(),
    ]);
    const origin = company?.shippingConfig?.origin ?? null;
    const lastById = new Map(lastAssigned.map((r) => [r.deliveryId, new Date(r.last).getTime()]));

    const candidates: Candidate[] = ids.map((id) => {
      const loc = locations.find((l) => l.deliveryId === id);
      const fresh = !!loc && now.getTime() - new Date(loc.recordedAt).getTime() < FRESH_LOCATION_MS;
      const distanceMeters =
        fresh && origin
          ? Math.round(distanceKm({ lat: Number(loc!.lat), lng: Number(loc!.lng) }, origin) * 1000)
          : null;
      return { id, hasFreshLocation: fresh, distanceMeters, hasPush: pushIds.has(id), lastAssignedAt: lastById.get(id) ?? 0 };
    });

    return candidates.sort((a, b) => {
      if (a.hasFreshLocation !== b.hasFreshLocation) return a.hasFreshLocation ? -1 : 1;
      if (a.distanceMeters != null && b.distanceMeters != null && a.distanceMeters !== b.distanceMeters) {
        return a.distanceMeters - b.distanceMeters;
      }
      if (a.hasPush !== b.hasPush) return a.hasPush ? -1 : 1;
      return a.lastAssignedAt - b.lastAssignedAt;
    });
  }

  // Ofertas vencidas → siguiente candidato.
  async sweepExpired(now = new Date()): Promise<number> {
    const expired: Array<{ order_id: string }> = await this.offerRepo.query(
      `UPDATE "delivery_offers" SET "status" = 'expired', "responded_at" = $1
       WHERE "status" = 'pending' AND "expires_at" <= $1
       RETURNING "order_id"`,
      [now],
    );
    const rows = Array.isArray(expired[0]) ? (expired[0] as unknown as Array<{ order_id: string }>) : expired;
    for (const row of rows) await this.offerNext(row.order_id, [], now);
    return rows.length;
  }

  // ── Lo usa OrdersService ────────────────────────────────────────────────

  async activeOfferFor(deliveryId: string, now = new Date()): Promise<DeliveryOffer | null> {
    return this.offerRepo.findOne({
      where: { deliveryId, status: DeliveryOfferStatus.PENDING, expiresAt: MoreThan(now) },
      order: { createdAt: 'DESC' },
    });
  }

  // Pedidos que se le están ofreciendo a OTRO repartidor (no se muestran ni
  // se pueden reclamar).
  async ordersOfferedToOthers(deliveryId: string, now = new Date()): Promise<Set<string>> {
    const rows = await this.offerRepo.find({
      where: { status: DeliveryOfferStatus.PENDING, deliveryId: Not(deliveryId), expiresAt: MoreThan(now) },
      select: ['orderId'],
    });
    return new Set(rows.map((r) => r.orderId));
  }

  async pendingOfferForOrder(orderId: string, now = new Date()): Promise<DeliveryOffer | null> {
    return this.offerRepo.findOne({ where: { orderId, status: DeliveryOfferStatus.PENDING, expiresAt: MoreThan(now) } });
  }

  // Acepta si sigue vigente y es suya. Devuelve el pedido o null si venció.
  async markAccepted(offerId: string, deliveryId: string, now = new Date()): Promise<string | null> {
    const res = await this.offerRepo
      .createQueryBuilder()
      .update(DeliveryOffer)
      .set({ status: DeliveryOfferStatus.ACCEPTED, respondedAt: now })
      .where('id = :offerId AND delivery_id = :deliveryId AND status = :pending AND expires_at > :now', {
        offerId,
        deliveryId,
        pending: DeliveryOfferStatus.PENDING,
        now,
      })
      .execute();
    if (!res.affected) return null;
    const offer = await this.offerRepo.findOne({ where: { id: offerId }, select: ['orderId'] });
    return offer?.orderId ?? null;
  }

  async reject(offerId: string, deliveryId: string, now = new Date()): Promise<boolean> {
    const res = await this.offerRepo
      .createQueryBuilder()
      .update(DeliveryOffer)
      .set({ status: DeliveryOfferStatus.REJECTED, respondedAt: now })
      .where('id = :offerId AND delivery_id = :deliveryId AND status = :pending', {
        offerId,
        deliveryId,
        pending: DeliveryOfferStatus.PENDING,
      })
      .execute();
    if (!res.affected) return false;
    const offer = await this.offerRepo.findOne({ where: { id: offerId }, select: ['orderId'] });
    if (offer) await this.offerNext(offer.orderId, [], now);
    return true;
  }

  // El pedido lo tomó alguien por otra vía: se cierran las ofertas abiertas.
  async cancelPendingForOrder(orderId: string): Promise<void> {
    await this.offerRepo.update(
      { orderId, status: DeliveryOfferStatus.PENDING },
      { status: DeliveryOfferStatus.CANCELLED, respondedAt: new Date() },
    );
  }
}
