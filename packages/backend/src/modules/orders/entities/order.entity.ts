import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
  BeforeInsert,
} from 'typeorm';
import { randomInt } from 'crypto';
import { Company, FleetType } from '../../users/entities/company.entity';
import { OrderItem } from './order-item.entity';
import { OrderMessage } from './order-message.entity';

export enum OrderStatus {
  NUEVO       = 'Nuevo',
  ACEPTADO    = 'Aceptado',
  PREPARACION = 'Preparacion',
  DESPACHADO  = 'Despachado',
  ENTREGADO   = 'Entregado',
  CANCELADO   = 'Cancelado',
}

export enum PaymentMethod {
  EFECTIVO      = 'Efectivo',
  TRANSFERENCIA = 'Transferencia',
  MERCADO_PAGO  = 'MercadoPago',
}

// Transiciones de estado válidas (spec: Nuevo→Aceptado→Preparacion→Despachado→Entregado)
export const VALID_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  [OrderStatus.NUEVO]:       [OrderStatus.ACEPTADO, OrderStatus.CANCELADO],
  [OrderStatus.ACEPTADO]:    [OrderStatus.PREPARACION, OrderStatus.CANCELADO],
  [OrderStatus.PREPARACION]: [OrderStatus.DESPACHADO, OrderStatus.CANCELADO],
  [OrderStatus.DESPACHADO]:  [OrderStatus.ENTREGADO],
  [OrderStatus.ENTREGADO]:   [],
  [OrderStatus.CANCELADO]:   [],
};

// ADR-032: etapas del viaje de un pedido con repartidor independiente. El
// estado del pedido sigue en Despachado hasta Entregado.
export enum DeliveryStage {
  ASSIGNED = 'assigned', // lo tomó
  PICKED_UP = 'picked_up', // lo retiró del local, va en camino
  ARRIVING = 'arriving', // está llegando
  FAILED = 'failed', // no se pudo entregar
  RETURNED = 'returned', // la mercadería volvió al local
}

export enum DeliveryFailureReason {
  BUYER_ABSENT = 'buyer_absent',
  WRONG_ADDRESS = 'wrong_address',
  REJECTED_BY_BUYER = 'rejected_by_buyer',
  UNSAFE_ACCESS = 'unsafe_access',
  OTHER = 'other',
}

export interface DeliveryProof {
  method: 'code' | 'photo';
  photoKey?: string; // bucket privado (ADR-030)
  note?: string;
  lat?: number;
  lng?: number;
  distanceMeters?: number | null; // a la dirección de entrega, si se conoce
  at: string;
}

export interface DeliveryFailure {
  reason: DeliveryFailureReason;
  note?: string | null;
  photoKey?: string;
  deliveryId: string;
  at: string;
  returnedAt?: string;
  returnedBy?: 'delivery' | 'company';
}

export function generateDeliveryCode(): string {
  return String(randomInt(0, 10000)).padStart(4, '0');
}

@Entity('orders')
export class Order {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id' })
  companyId: string;

  @ManyToOne(() => Company)
  @JoinColumn({ name: 'company_id' })
  company: Company;

  // ID del comprador (usuario del marketplace, entidad Buyer en Fase 2)
  @Column({ name: 'buyer_id', length: 36 })
  buyerId: string;

  @Column({ name: 'buyer_name', length: 200, nullable: true })
  buyerName: string;

  @Column({ name: 'buyer_email', length: 150, nullable: true })
  buyerEmail: string;

  @Column({ name: 'buyer_phone', length: 20, nullable: true })
  buyerPhone: string;

  @Index()
  @Column({ name: 'order_number', unique: true, length: 20 })
  orderNumber: string;

  @Column({ type: 'enum', enum: OrderStatus, default: OrderStatus.NUEVO })
  status: OrderStatus;

  @Column({ name: 'rejection_reason', nullable: true, length: 500 })
  rejectionReason: string;

  // Repartidor (CompanyUser con rol Logistica) que reclamó este pedido, ver
  // ADR-017 y docs/specs/fase4a-repartidores-asignacion.md. Null = disponible.
  @Column({ name: 'assigned_driver_id', type: 'uuid', nullable: true })
  assignedDriverId: string | null;

  @Column({ name: 'assigned_at', type: 'timestamptz', nullable: true })
  assignedAt: Date | null;

  // Repartidor independiente (entidad Delivery, sin empresa) que reclamó
  // este pedido -- ver ADR-026. Mutuamente excluyente con assignedDriverId:
  // un pedido lo toma el repartidor interno de la empresa O un delivery
  // independiente de todo el marketplace, nunca ambos.
  @Column({ name: 'assigned_delivery_id', type: 'uuid', nullable: true })
  assignedDeliveryId: string | null;

  @Column({ name: 'assigned_delivery_at', type: 'timestamptz', nullable: true })
  assignedDeliveryAt: Date | null;

  @OneToMany(() => OrderItem, (item) => item.order, { cascade: true })
  items: OrderItem[];

  @OneToMany(() => OrderMessage, (msg) => msg.order, { cascade: true })
  messages: OrderMessage[];

  // Total en centavos de ARS (incluye shippingCost, ver ADR-012)
  @Column({ name: 'total_amount', type: 'bigint' })
  totalAmount: number;

  // Costo de envío en centavos de ARS, resuelto server-side contra las
  // DeliveryZone de la empresa (ver ADR-012). 0 si la empresa no tiene
  // zonas configuradas o el código postal no matchea ninguna.
  @Column({ name: 'shipping_cost', type: 'bigint', default: 0 })
  shippingCost: number;

  @Column({ name: 'shipping_zone_name', nullable: true, length: 100 })
  shippingZoneName: string;

  // Ver ADR-028: opción de envío que eligió el comprador. NULL = pedido
  // anterior a ADR-028, se trata como tercerizada.
  @Column({ name: 'fleet_type', type: 'varchar', length: 20, nullable: true })
  fleetType: FleetType | null;

  // Snapshot de dónde/cuándo retirar (solo retiro_local).
  @Column({ name: 'pickup_info', type: 'jsonb', nullable: true })
  pickupInfo: { address?: string | null; hours?: string | null } | null;

  // Peso total (Σ peso × cantidad). weightIncomplete = algún producto sin
  // peso cargado → el pedido se trata como grande.
  @Column({ name: 'total_weight_kg', type: 'numeric', precision: 12, scale: 3, nullable: true, transformer: { to: (v?: number | null) => v, from: (v?: string | null) => (v == null ? null : Number(v)) } })
  totalWeightKg: number | null;

  @Column({ name: 'weight_incomplete', default: false })
  weightIncomplete: boolean;

  // Ver ADR-028 (rev. 19/11): ubicación de la entrega según Google
  // (coordenadas, barrios) y distancia al local. Define el costo de envío y
  // qué repartidores ven el pedido. Null si Google no estaba disponible.
  @Column({ name: 'delivery_geo', type: 'jsonb', nullable: true })
  deliveryGeo: {
    placeId: string;
    lat: number;
    lng: number;
    areaNames: string[];
    province: string | null;
    postalCode: string | null;
    distanceKm: number | null;
  } | null;

  @Column({ length: 3, default: 'ARS' })
  currency: string;

  @Column({ nullable: true, type: 'text' })
  notes: string;

  // Dirección de entrega
  @Column({ name: 'delivery_address', type: 'jsonb', nullable: true })
  deliveryAddress: {
    street: string;
    city: string;
    province: string;
    postalCode: string;
    notes?: string;
  };

  // Ruta calculada con Google Directions API al pasar a Despachado (ver
  // ADR-027 / fase4e). Se calcula UNA sola vez (origen Company.address,
  // destino deliveryAddress, ambos texto libre) y se cachea aca -- no se
  // vuelve a pedir en cada poll de posicion del repartidor. Null si Google
  // Maps esta deshabilitado o Directions API no pudo resolver la ruta
  // (no bloquea el despacho del pedido).
  @Column({ name: 'route_polyline', type: 'text', nullable: true })
  routePolyline: string | null;

  @Column({ name: 'route_distance_meters', type: 'int', nullable: true })
  routeDistanceMeters: number | null;

  @Column({ name: 'route_duration_seconds', type: 'int', nullable: true })
  routeDurationSeconds: number | null;

  @Column({ name: 'route_calculated_at', type: 'timestamptz', nullable: true })
  routeCalculatedAt: Date | null;

  @Column({ name: 'scheduled_delivery_date', type: 'timestamptz', nullable: true })
  scheduledDeliveryDate: Date;

  @Column({ name: 'actual_delivery_date', type: 'timestamptz', nullable: true })
  actualDeliveryDate: Date;

  @Column({ name: 'payment_method', type: 'enum', enum: PaymentMethod, default: PaymentMethod.EFECTIVO })
  paymentMethod: PaymentMethod;

  // Pago con MercadoPago (ver ADR-007). Nulos si el pedido usa efectivo/transferencia.
  @Column({ name: 'mp_preference_id', nullable: true, length: 100 })
  mpPreferenceId: string;

  @Column({ name: 'mp_payment_id', nullable: true, length: 100 })
  mpPaymentId: string;

  @Column({ name: 'payment_url', nullable: true, type: 'text' })
  paymentUrl: string;

  // Estado crudo que informa MercadoPago (approved, rejected, pending, in_process)
  @Column({ name: 'payment_status', nullable: true, length: 30 })
  paymentStatus: string;

  // Comisión de ObraYa sobre itemsTotal (sin envío), calculada al crear el
  // pedido con Company.platformCommissionPercent vigente en ese momento.
  // En centavos de ARS, misma convención que totalAmount.
  @Column({ name: 'platform_commission_amount', type: 'bigint', default: 0 })
  platformCommissionAmount: number;

  // Fee que cobra Mercado Pago por procesar el pago (suma de fee_details del
  // Payment), en centavos de ARS. Null hasta que el webhook confirma el pago;
  // 0 para pedidos que no se pagan con MercadoPago (Efectivo/Transferencia).
  @Column({ name: 'mp_fee_amount', type: 'bigint', nullable: true })
  mpFeeAmount: number | null;

  // Lo que efectivamente le corresponde cobrar al fabricante/vendedor:
  // totalAmount - platformCommissionAmount - mpFeeAmount. Null hasta que se
  // conoce el fee de MP (pedidos en efectivo/transferencia se calculan al crear).
  @Column({ name: 'net_amount_to_company', type: 'bigint', nullable: true })
  netAmountToCompany: number | null;

  // ADR-029: foto de lo que gana el repartidor independiente que entregó el
  // pedido (envío − comisión de ObraYa sobre el envío) y de esa comisión.
  // Null si no lo entregó un repartidor independiente. Si no es null, el
  // envío completo ya no forma parte de netAmountToCompany.
  // ── ADR-032: viaje y prueba de entrega ──────────────────────────────────

  // Código que el comprador le dicta al repartidor al recibir. Nunca se le
  // devuelve al repartidor.
  @Column({ name: 'delivery_code', type: 'varchar', length: 4, nullable: true })
  deliveryCode: string | null;

  @Column({ name: 'delivery_code_attempts', type: 'int', default: 0 })
  deliveryCodeAttempts: number;

  @Column({ name: 'delivery_stage', type: 'enum', enum: DeliveryStage, enumName: 'order_delivery_stage_enum', nullable: true })
  deliveryStage: DeliveryStage | null;

  @Column({ name: 'picked_up_at', type: 'timestamptz', nullable: true })
  pickedUpAt: Date | null;

  @Column({ name: 'arriving_at', type: 'timestamptz', nullable: true })
  arrivingAt: Date | null;

  @Column({ name: 'delivery_proof', type: 'jsonb', nullable: true })
  deliveryProof: DeliveryProof | null;

  @Column({ name: 'delivery_failure', type: 'jsonb', nullable: true })
  deliveryFailure: DeliveryFailure | null;

  @BeforeInsert()
  assignDeliveryCode() {
    if (!this.deliveryCode) this.deliveryCode = generateDeliveryCode();
  }

  @Column({ name: 'delivery_earning_amount', type: 'bigint', nullable: true })
  deliveryEarningAmount: number | null;

  @Column({ name: 'delivery_platform_fee_amount', type: 'bigint', nullable: true })
  deliveryPlatformFeeAmount: number | null;

  // Factura electrónica AFIP (ver ADR-010). Se emite al pasar a Despachado;
  // nulos si AFIP no está configurado o el pedido aún no llegó a ese estado.
  @Column({ name: 'afip_cae', nullable: true, length: 20 })
  afipCae: string;

  @Column({ name: 'afip_cae_expiration', nullable: true })
  afipCaeExpiration: Date;

  @Column({ name: 'afip_invoice_number', nullable: true, length: 20 })
  afipInvoiceNumber: string;

  // 'B' | 'C' — nunca 'A' (Buyer no tiene CUIT propio, ver ADR-010)
  @Column({ name: 'afip_invoice_type', nullable: true, length: 5 })
  afipInvoiceType: string;

  // 'emitida' | 'error'
  @Column({ name: 'afip_status', nullable: true, length: 20 })
  afipStatus: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
