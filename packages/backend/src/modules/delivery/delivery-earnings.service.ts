import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Delivery } from './entities/delivery.entity';
import { DeliveryLedgerEntry, DeliveryLedgerEntryType } from './entities/delivery-ledger-entry.entity';
import type { Order } from '../orders/entities/order.entity';
import { PaymentMethod } from '../orders/entities/order.entity';

export interface DeliveryPayQuote {
  // Lo que gana el repartidor por llevar el pedido (centavos).
  earning: number;
  // Comisión de ObraYa sobre el envío (centavos).
  platformFee: number;
  // Efectivo que tiene que cobrarle al comprador (0 si no es en efectivo).
  cashToCollect: number;
}

export type SettlementKind = 'payout' | 'cash_deposit' | 'adjustment';

// Ver ADR-029: ganancias y liquidación de repartidores independientes.
@Injectable()
export class DeliveryEarningsService {
  constructor(
    @InjectRepository(DeliveryLedgerEntry)
    private readonly ledgerRepo: Repository<DeliveryLedgerEntry>,
    @InjectRepository(Delivery)
    private readonly deliveryRepo: Repository<Delivery>,
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
  ) {}

  // Comisión de ObraYa sobre el envío, en % (default 0: el repartidor se
  // lleva el envío entero). Acotada a [0, 100].
  platformFeePercent(): number {
    const raw = Number(this.config.get<string>('DELIVERY_PLATFORM_FEE_PERCENT') ?? 0);
    if (!Number.isFinite(raw)) return 0;
    return Math.min(100, Math.max(0, raw));
  }

  quote(order: Pick<Order, 'shippingCost' | 'totalAmount' | 'paymentMethod'>): DeliveryPayQuote {
    const shipping = Math.max(0, Number(order.shippingCost ?? 0));
    const platformFee = Math.round((shipping * this.platformFeePercent()) / 100);
    return {
      earning: shipping - platformFee,
      platformFee,
      cashToCollect: order.paymentMethod === PaymentMethod.EFECTIVO ? Number(order.totalAmount ?? 0) : 0,
    };
  }

  // Se llama dentro de la transacción que marca Entregado. Idempotente: el
  // índice único (order_id, type) descarta un segundo registro del mismo pedido.
  async recordDelivered(
    manager: EntityManager,
    order: Pick<Order, 'id' | 'orderNumber' | 'shippingCost' | 'totalAmount' | 'paymentMethod'>,
    deliveryId: string,
    quote: DeliveryPayQuote = this.quote(order),
  ): Promise<void> {
    const rows: Partial<DeliveryLedgerEntry>[] = [];
    if (quote.earning > 0) {
      rows.push({
        deliveryId,
        orderId: order.id,
        type: DeliveryLedgerEntryType.EARNING,
        amount: quote.earning,
        description: `Envío del pedido ${order.orderNumber}`,
      });
    }
    if (quote.cashToCollect > 0) {
      rows.push({
        deliveryId,
        orderId: order.id,
        type: DeliveryLedgerEntryType.CASH_COLLECTED,
        amount: -quote.cashToCollect,
        description: `Efectivo cobrado en el pedido ${order.orderNumber}`,
      });
    }
    if (!rows.length) return;
    await manager
      .createQueryBuilder()
      .insert()
      .into(DeliveryLedgerEntry)
      .values(rows)
      .orIgnore()
      .execute();
  }

  async balance(deliveryId: string, manager: EntityManager = this.dataSource.manager): Promise<number> {
    const row = await manager
      .createQueryBuilder(DeliveryLedgerEntry, 'e')
      .select('COALESCE(SUM(e.amount), 0)', 'balance')
      .where('e.deliveryId = :deliveryId', { deliveryId })
      .getRawOne<{ balance: string }>();
    return Number(row?.balance ?? 0);
  }

  // "Mis ganancias" del repartidor.
  async summary(deliveryId: string, page = 1, limit = 30) {
    const take = Math.min(100, Math.max(1, limit));
    const skip = (Math.max(1, page) - 1) * take;
    const weekStart = startOfWeek(new Date());

    const [totals, [entries, total], balance] = await Promise.all([
      this.ledgerRepo
        .createQueryBuilder('e')
        .select(`COALESCE(SUM(e.amount) FILTER (WHERE e.type = 'earning'), 0)`, 'earnedTotal')
        .addSelect(`COALESCE(SUM(e.amount) FILTER (WHERE e.type = 'earning' AND e.createdAt >= :weekStart), 0)`, 'earnedThisWeek')
        .addSelect(`COUNT(*) FILTER (WHERE e.type = 'earning')`, 'deliveredCount')
        .addSelect(`COALESCE(-SUM(e.amount) FILTER (WHERE e.type = 'payout'), 0)`, 'paidTotal')
        .where('e.deliveryId = :deliveryId', { deliveryId, weekStart })
        .getRawOne(),
      this.ledgerRepo.findAndCount({ where: { deliveryId }, order: { createdAt: 'DESC' }, take, skip }),
      this.balance(deliveryId),
    ]);

    return {
      balance,
      earnedTotal: Number(totals?.earnedTotal ?? 0),
      earnedThisWeek: Number(totals?.earnedThisWeek ?? 0),
      deliveredCount: Number(totals?.deliveredCount ?? 0),
      paidTotal: Number(totals?.paidTotal ?? 0),
      platformFeePercent: this.platformFeePercent(),
      entries: entries.map(toEntryDto),
      total,
      page: Math.max(1, page),
      limit: take,
    };
  }

  // Panel de SuperAdmin: saldo de cada repartidor con datos de cobro.
  async listBalances() {
    const rows = await this.deliveryRepo
      .createQueryBuilder('d')
      .leftJoin(DeliveryLedgerEntry, 'e', 'e.delivery_id = d.id')
      .select([
        'd.id AS id',
        'd.first_name AS "firstName"',
        'd.last_name AS "lastName"',
        'd.email AS email',
        'd.phone AS phone',
        'd.vehicle_type AS "vehicleType"',
        'd.is_active AS "isActive"',
        'd.verification_status AS "verificationStatus"',
        'd.cuil AS cuil',
        'd.payout_cbu AS "payoutCbu"',
        'd.payout_alias AS "payoutAlias"',
        'd.payout_holder_name AS "payoutHolderName"',
      ])
      .addSelect('COALESCE(SUM(e.amount), 0)', 'balance')
      .addSelect(`COALESCE(SUM(e.amount) FILTER (WHERE e.type = 'earning'), 0)`, 'earnedTotal')
      .addSelect(`COALESCE(-SUM(e.amount) FILTER (WHERE e.type = 'cash_collected'), 0)`, 'cashCollectedTotal')
      .addSelect(`MAX(e.created_at) FILTER (WHERE e.type = 'payout')`, 'lastPayoutAt')
      .groupBy('d.id')
      // Primero los que tienen algo pendiente (a pagar o a depositar).
      .orderBy('ABS(COALESCE(SUM(e.amount), 0))', 'DESC')
      .addOrderBy('d.created_at', 'DESC')
      .getRawMany();

    return rows.map((r) => ({
      ...r,
      balance: Number(r.balance),
      earnedTotal: Number(r.earnedTotal),
      cashCollectedTotal: Number(r.cashCollectedTotal),
    }));
  }

  async ledger(deliveryId: string, page = 1, limit = 50) {
    const exists = await this.deliveryRepo.count({ where: { id: deliveryId } });
    if (!exists) throw new NotFoundException('Repartidor no encontrado');
    return this.summary(deliveryId, page, limit);
  }

  // Pago de ObraYa al repartidor, depósito del efectivo o ajuste manual.
  // amount siempre positivo; el signo lo pone el tipo (ajuste: el que venga).
  async registerSettlement(
    deliveryId: string,
    input: { kind: SettlementKind; amount: number; reference?: string; description?: string },
    createdBy: string,
  ) {
    const amount = Math.round(Number(input.amount));
    if (!Number.isFinite(amount) || amount === 0) throw new BadRequestException('El monto no puede ser 0');
    if (input.kind !== 'adjustment' && amount < 0) throw new BadRequestException('El monto tiene que ser positivo');
    if (input.kind === 'adjustment' && !input.description?.trim()) {
      throw new BadRequestException('Un ajuste necesita un motivo');
    }

    return this.dataSource.transaction(async (manager) => {
      // Bloquea la fila del repartidor: dos pagos simultáneos no pueden
      // pasar el control de saldo a la vez.
      const delivery = await manager.findOne(Delivery, {
        where: { id: deliveryId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!delivery) throw new NotFoundException('Repartidor no encontrado');

      const balance = await this.balance(deliveryId, manager);
      let signed: number;
      let type: DeliveryLedgerEntryType;
      if (input.kind === 'payout') {
        if (balance <= 0) {
          throw new BadRequestException(
            balance < 0
              ? `El repartidor no tiene saldo a favor: debe depositar ${formatArs(-balance)} de efectivo`
              : 'El repartidor no tiene saldo a favor',
          );
        }
        if (amount > balance) {
          throw new BadRequestException(`No se puede pagar más que el saldo a favor del repartidor (${formatArs(balance)})`);
        }
        signed = -amount;
        type = DeliveryLedgerEntryType.PAYOUT;
      } else if (input.kind === 'cash_deposit') {
        if (balance >= 0) {
          throw new BadRequestException('El repartidor no debe efectivo: su saldo está al día o a favor');
        }
        if (amount > -balance) {
          throw new BadRequestException(
            `El depósito supera lo que el repartidor debe (${formatArs(-balance)}; sus ganancias ya se descontaron del efectivo)`,
          );
        }
        signed = amount;
        type = DeliveryLedgerEntryType.CASH_DEPOSIT;
      } else {
        signed = amount;
        type = DeliveryLedgerEntryType.ADJUSTMENT;
      }

      const entry = await manager.save(
        manager.create(DeliveryLedgerEntry, {
          deliveryId,
          orderId: null,
          type,
          amount: signed,
          reference: input.reference?.trim() || null,
          description:
            input.description?.trim() ||
            (type === DeliveryLedgerEntryType.PAYOUT ? 'Transferencia de ObraYa' : 'Depósito de efectivo a ObraYa'),
          createdBy,
        }),
      );
      return { entry: toEntryDto(entry), balance: balance + signed };
    });
  }
}

function toEntryDto(e: DeliveryLedgerEntry) {
  return {
    id: e.id,
    type: e.type,
    amount: Number(e.amount),
    orderId: e.orderId,
    description: e.description,
    reference: e.reference,
    createdBy: e.createdBy,
    createdAt: e.createdAt,
  };
}

// Lunes 00:00 hora de Argentina (UTC-3, sin horario de verano).
export function startOfWeek(now: Date): Date {
  const ar = new Date(now.getTime() - 3 * 3600 * 1000);
  const day = (ar.getUTCDay() + 6) % 7; // 0 = lunes
  const monday = Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate() - day);
  return new Date(monday + 3 * 3600 * 1000);
}

function formatArs(cents: number): string {
  return `$${(cents / 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
