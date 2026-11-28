import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  AfterLoad,
} from 'typeorm';
import { CompanyUser } from './company-user.entity';
import type { GeoArea } from '../../geo/geo.types';

export enum CompanyStatus {
  PENDING = 'pending',     // Esperando aprobación manual por ObraYa
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
  REJECTED = 'rejected',
}

// Condición frente al IVA del fabricante/vendedor. Determina el tipo de
// factura electrónica que se emite (ver ADR-010): Responsable Inscripto
// factura Factura B, Monotributo/Exento facturan Factura C. Como los
// compradores (Buyer) no tienen CUIT propio, nunca se emite Factura A.
export enum CompanyIvaCondition {
  RESPONSABLE_INSCRIPTO = 'RI',
  MONOTRIBUTO = 'MONOTRIBUTO',
  EXENTO = 'EXENTO',
}

// Ver spec MVP-backoffice-fabricantes.md, punto 8 "Configuracion Logistica".
export enum FleetType {
  PROPIA = 'propia',
  TERCERIZADA = 'tercerizada',
  RETIRO_LOCAL = 'retiro_local',
}

// Ver ADR-028: una zona ofrece una o varias opciones de envío; el comprador
// elige una en el checkout. El retiro también es por zona.
export interface DeliveryOption {
  type: FleetType;
  // Costo de envío en centavos de ARS, igual convención que Order.totalAmount.
  shippingCost: number;
  promisedHours: number;
  // Solo retiro_local: dónde y cuándo retirar.
  pickupAddress?: string | null;
  pickupHours?: string | null;
}

export interface DeliveryZone {
  id: string;
  name: string;
  // Códigos postales cubiertos por esta zona (match exacto, ver resolveDeliveryZone).
  zipCodes: string[];
  options: DeliveryOption[];
}

// Forma vieja (ADR-012, antes de ADR-028): una sola opción por zona.
interface LegacyDeliveryZone {
  id: string;
  name: string;
  zipCodes: string[];
  fleetType?: FleetType;
  shippingCost?: number;
  promisedHours?: number;
  options?: DeliveryOption[];
}

// Acepta zonas con la forma vieja (por si quedó algún dato sin migrar) y
// devuelve siempre la forma nueva.
export function normalizeDeliveryZone(zone: LegacyDeliveryZone): DeliveryZone {
  const options: DeliveryOption[] = zone.options?.length
    ? zone.options
    : zone.fleetType
      ? [{ type: zone.fleetType, shippingCost: zone.shippingCost ?? 0, promisedHours: zone.promisedHours ?? 0 }]
      : [];
  return { id: zone.id, name: zone.name, zipCodes: zone.zipCodes ?? [], options };
}

export function normalizeDeliveryZones(zones: unknown): DeliveryZone[] {
  return Array.isArray(zones) ? zones.map((z) => normalizeDeliveryZone(z as LegacyDeliveryZone)) : [];
}

export function normalizePostalCode(value: string | null | undefined): string {
  return (value ?? '').trim().toUpperCase();
}

// Ver ADR-028 (rev. 19/11): configuración de envíos basada en Google.
// - origin: dirección del local (coordenadas de Google).
// - rings: anillos de distancia desde el local, cada uno con sus opciones
//   (flota propia y/o tercerizada) con costo y tiempo.
// - pickup: retiro en el local, ofrecido a compradores de ciertos barrios
//   (vacío = a cualquiera).
export interface ShippingOrigin {
  placeId: string;
  address: string;
  lat: number;
  lng: number;
}

export interface DistanceRing {
  id: string;
  maxKm: number;
  options: DeliveryOption[];
}

export interface PickupConfig {
  enabled: boolean;
  address: string;
  hours?: string | null;
  promisedHours: number;
  areas: GeoArea[];
}

export interface ShippingConfig {
  origin: ShippingOrigin | null;
  rings: DistanceRing[];
  pickup: PickupConfig | null;
}

// Resuelve la zona de entrega para un código postal dado. Match exacto sobre
// zipCodes (sin geocoding/polígonos, ver limitación conocida en ADR-012).
// Si la empresa no configuró zonas, o el código postal no matchea ninguna,
// devuelve null: el checkout no bloquea, solo no puede cotizar el envío.
export function resolveDeliveryZone(
  zones: unknown,
  postalCode: string | null | undefined,
): DeliveryZone | null {
  const normalized = normalizePostalCode(postalCode);
  if (!normalized) return null;
  return (
    normalizeDeliveryZones(zones).find((zone) =>
      zone.zipCodes.some((zip) => normalizePostalCode(zip) === normalized),
    ) ?? null
  );
}

@Entity('companies')
export class Company {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true, length: 11 })
  cuit: string;

  @Column({ name: 'razon_social', length: 200 })
  razonSocial: string;

  @Column({ unique: true, length: 150 })
  email: string;

  @Column({ nullable: true, length: 20 })
  phone: string;

  @Column({ nullable: true, name: 'logo_url', length: 500 })
  logoUrl: string;

  @Column({
    type: 'enum',
    enum: CompanyStatus,
    default: CompanyStatus.PENDING,
  })
  status: CompanyStatus;

  @Column({
    name: 'iva_condition',
    type: 'enum',
    enum: CompanyIvaCondition,
    default: CompanyIvaCondition.RESPONSABLE_INSCRIPTO,
  })
  ivaCondition: CompanyIvaCondition;

  // Datos bancarios (encriptados en v2, por ahora JSON)
  @Column({ name: 'banking_data', type: 'jsonb', nullable: true })
  bankingData: {
    cbu?: string;
    alias?: string;
    bank?: string;
    accountHolder?: string;
  };

  // Zonas de entrega configuradas (ver DeliveryZone arriba). Reemplaza al viejo
  // `coverageZones: string[]` (solo códigos postales, sin costo/tiempo/flota).
  @Column({ name: 'delivery_zones', type: 'jsonb', nullable: true })
  deliveryZones: DeliveryZone[];

  // Ver ADR-028 (rev. 19/11). Si está configurado tiene prioridad sobre
  // deliveryZones (zonas viejas por código postal, que quedan como respaldo).
  @Column({ name: 'shipping_config', type: 'jsonb', nullable: true })
  shippingConfig: ShippingConfig | null;

  // Derivado de deliveryZones: lista plana de códigos postales cubiertos, para
  // los componentes que solo necesitan "cuántas zonas cubre" (StoreCard ETA
  // placeholder). No se persiste.
  // Ver ADR-028: cualquier zona con la forma vieja se lee con la nueva.
  @AfterLoad()
  normalizeZonesAfterLoad() {
    if (this.deliveryZones) this.deliveryZones = normalizeDeliveryZones(this.deliveryZones);
  }

  get coverageZones(): string[] {
    return (this.deliveryZones ?? []).flatMap((z) => z.zipCodes);
  }

  @Column({ nullable: true, length: 300 })
  address: string;

  @Column({ nullable: true, length: 100 })
  city: string;

  @Column({ nullable: true, length: 100 })
  province: string;

  // Fecha de aprobación manual por equipo ObraYa
  @Column({ name: 'approved_at', nullable: true })
  approvedAt: Date;

  @Column({ name: 'approved_by', nullable: true, length: 100 })
  approvedBy: string;

  // Comisión del repartidor sobre el shippingCost del pedido, en porcentaje
  // entero (0-100). Reemplaza el `COMMISSION = 0.08` hardcodeado del frontend
  // de reparto (ver ADR-017).
  @Column({ name: 'driver_commission_percent', type: 'int', default: 8 })
  driverCommissionPercent: number;

  // Comisión que cobra ObraYa sobre el total de venta (itemsTotal, sin
  // envío) de cada pedido, en porcentaje entero (0-100). Default 4% a nivel
  // plataforma; queda por empresa para permitir tarifas negociadas a futuro.
  @Column({ name: 'platform_commission_percent', type: 'int', default: 4 })
  platformCommissionPercent: number;

  @OneToMany(() => CompanyUser, (user) => user.company)
  users: CompanyUser[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
