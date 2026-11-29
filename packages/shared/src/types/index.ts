// Shared TypeScript types between backend, frontend, and mobile

export interface Company {
  id: string;
  name: string;
  legalName?: string;
  cuit?: string;
  email: string;
  phone?: string;
  address?: string;
  city?: string;
  province?: string;
  country?: string;
  logo?: string;
  // Comision del repartidor sobre el shippingCost, en porcentaje entero
  // (0-100), default 8. Ver ADR-017.
  driverCommissionPercent?: number;
  createdAt: Date;
  updatedAt: Date;
}

export type FleetType = 'propia' | 'tercerizada' | 'retiro_local';

// Opción de envío de una zona (ver ADR-028). El comprador elige una.
export interface DeliveryOption {
  type: FleetType;
  shippingCost: number; // centavos de ARS
  promisedHours: number;
  // Solo retiro_local
  pickupAddress?: string | null;
  pickupHours?: string | null;
}

// Zona de entrega configurada por el fabricante (ADR-012, ADR-028): códigos
// postales + una o varias opciones de envío.
export interface DeliveryZone {
  id: string;
  name: string;
  zipCodes: string[];
  options: DeliveryOption[];
}

// ADR-028 (rev. 19/11): envíos con Google (local + distancia + barrios).
export interface GeoArea {
  placeId: string;
  name: string;
  province: string | null;
}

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

// Vehículos de repartidores (ADR-028: capacidad por vehículo).
export type VehicleType = 'APie' | 'Bicicleta' | 'Moto' | 'Auto' | 'Camioneta' | 'Camion';

export interface CompanyUser {
  id: string;
  companyId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'Admin' | 'Vendedor' | 'Logistica' | 'Contabilidad';
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductVariant {
  id: string;
  productId: string;
  name: string;
  sku?: string;
  description?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface Stock {
  id: string;
  productId: string;
  variantId?: string;
  quantity: number;
  reservedQuantity: number;
  availableQuantity: number;
  warehouseLocation?: string;
  lastRestockDate?: Date;
  updatedAt: Date;
}

export interface Price {
  id: string;
  productId: string;
  variantId?: string;
  baseCost?: number;
  sellingPrice: number;
  currency: string; // 'ARS', 'USD', etc.
  effectiveFrom: Date;
  effectiveTo?: Date;
  updatedAt: Date;
}

export interface Product {
  id: string;
  companyId: string;
  name: string;
  description?: string;
  category?: string;
  sku?: string;
  images?: string[];
  technicalSheetUrl?: string;
  variants?: ProductVariant[];
  stock?: Stock;
  price?: Price;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type OrderStatus = 'Nuevo' | 'Aceptado' | 'Preparacion' | 'Despachado' | 'Entregado' | 'Cancelado';

export type PaymentMethod = 'Efectivo' | 'Transferencia' | 'MercadoPago';

// Datos públicos de una empresa/fabricante, sin autenticación (ver ADR-003).
// averageRating/reviewCount son datos reales agregados desde Review (ver ADR-008).
// minPromisedHours/maxPromisedHours son datos reales agregados desde
// Company.deliveryZones (ver ADR-012) — undefined si la empresa no configuró
// ninguna zona todavía.
export interface PublicCompany {
  id: string;
  razonSocial: string;
  logoUrl?: string;
  city?: string;
  province?: string;
  coverageZones?: string[];
  averageRating?: number;
  reviewCount?: number;
  minPromisedHours?: number;
  maxPromisedHours?: number;
}

// Cotización de envío pública (ver ADR-012, GET /public/companies/:id/shipping-quote).
export type ShippingQuote =
  | {
      available: true;
      zoneName: string;
      distanceKm?: number | null;
      options: DeliveryOption[];
      // Primera opción, por compatibilidad (ADR-028)
      promisedHours: number;
      fleetType: FleetType;
      shippingCost: number;
    }
  | { available: false };

// Reseña de un comprador sobre un pedido entregado (ver ADR-008).
export interface Review {
  id: string;
  buyerId: string;
  companyId: string;
  orderId: string;
  rating: number;
  comment?: string;
  createdAt: Date;
}

// Producto tal como lo expone el catálogo público (ver ADR-003).
export interface PublicProduct {
  id: string;
  companyId: string;
  companyName?: string;
  name: string;
  category?: string;
  images?: string[];
  price?: {
    basePrice: number;
    finalPrice: number;
    discountPercent: number;
  };
}

// Banner de promoción activa en el home, derivado de Price.scheduledDiscount
// (ver ADR-009): no es una entidad propia, es el mismo descuento programado que
// ya resuelve el precio final del producto.
export interface PromotionBanner {
  productId: string;
  productName: string;
  image?: string;
  companyId: string;
  companyName?: string;
  label?: string;
  discountPercent: number;
  basePrice: number;
  finalPrice: number;
}

// Banner publicitario pago (ver ADR-021): a diferencia de PromotionBanner,
// no deriva de un descuento real — el fabricante/distribuidor paga por
// aparecer destacado, y el contenido (title/subtitle/cta) lo define el
// anunciante, no un precio.
export interface SponsoredBanner {
  id: string;
  companyId: string;
  companyName: string;
  title: string;
  subtitle?: string;
  imageUrl?: string;
  ctaLabel: string;
}

export interface OrderItem {
  id: string;
  orderId: string;
  productId: string;
  variantId?: string;
  productName?: string;
  productSku?: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  discountPercent?: number;
  notes?: string;
}

export interface OrderDeliveryAddress {
  street: string;
  city: string;
  province: string;
  postalCode: string;
  notes?: string;
}

export interface Order {
  id: string;
  companyId: string;
  buyerId: string;
  buyerName?: string;
  buyerEmail?: string;
  buyerPhone?: string;
  orderNumber: string;
  status: OrderStatus;
  rejectionReason?: string;
  // Repartidor que reclamó el pedido (ver ADR-017). Null/undefined = disponible.
  assignedDriverId?: string | null;
  assignedAt?: Date | null;
  // Delivery independiente (sin empresa) que reclamó el pedido (ver ADR-026).
  // Mutuamente excluyente con assignedDriverId.
  assignedDeliveryId?: string | null;
  assignedDeliveryAt?: Date | null;
  items: OrderItem[];
  totalAmount: number;
  shippingCost?: number;
  shippingZoneName?: string;
  currency: string;
  notes?: string;
  deliveryAddress?: OrderDeliveryAddress;
  createdAt: Date;
  updatedAt: Date;
  scheduledDeliveryDate?: Date;
  actualDeliveryDate?: Date;
  paymentMethod?: PaymentMethod;
  mpPreferenceId?: string;
  mpPaymentId?: string;
  paymentUrl?: string;
  paymentStatus?: string;
  // ADR-029: solo en los endpoints del repartidor independiente.
  deliveryPay?: DeliveryPayQuote;
  // ADR-032: viaje y prueba de entrega. deliveryCode solo lo reciben el
  // comprador y el comercio; el repartidor recibe deliveryCodeAttemptsLeft.
  fleetType?: string | null;
  deliveryCode?: string | null;
  deliveryCodeAttemptsLeft?: number;
  deliveryStage?: DeliveryStage | null;
  pickedUpAt?: Date | string | null;
  arrivingAt?: Date | string | null;
  deliveryProof?: DeliveryProof | null;
  deliveryFailure?: DeliveryFailure | null;
}

// ─── Viaje y prueba de entrega (ADR-032) ────────────────────────────────────

export type DeliveryStage = 'assigned' | 'picked_up' | 'arriving' | 'failed' | 'returned';

export type DeliveryFailureReason = 'buyer_absent' | 'wrong_address' | 'rejected_by_buyer' | 'unsafe_access' | 'other';

export const DELIVERY_FAILURE_LABELS: Record<DeliveryFailureReason, string> = {
  buyer_absent: 'No había nadie para recibir',
  wrong_address: 'La dirección es incorrecta',
  rejected_by_buyer: 'El comprador rechazó la mercadería',
  unsafe_access: 'No se pudo acceder de forma segura',
  other: 'Otro motivo',
};

export interface DeliveryProof {
  method: 'code' | 'photo';
  photoKey?: string;
  note?: string;
  lat?: number;
  lng?: number;
  distanceMeters?: number | null;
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

// ─── Ganancias de repartidores independientes (ADR-029) ─────────────────────
// Montos en centavos de ARS.

export interface DeliveryPayQuote {
  earning: number;
  platformFee: number;
  cashToCollect: number;
}

export type DeliveryLedgerEntryType = 'earning' | 'cash_collected' | 'payout' | 'cash_deposit' | 'adjustment';

// amount con signo: + ObraYa le debe al repartidor, − el repartidor le debe a ObraYa.
export interface DeliveryLedgerEntry {
  id: string;
  type: DeliveryLedgerEntryType;
  amount: number;
  orderId: string | null;
  description: string | null;
  reference: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface DeliveryEarningsSummary {
  balance: number;
  earnedTotal: number;
  earnedThisWeek: number;
  deliveredCount: number;
  paidTotal: number;
  platformFeePercent: number;
  entries: DeliveryLedgerEntry[];
  total: number;
  page: number;
  limit: number;
}

export interface DeliveryPayoutInfo {
  cuil: string | null;
  holderName: string | null;
  cbu: string | null;
  alias: string | null;
}

export interface DeliveryBalanceRow {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  vehicleType: string;
  isActive: boolean;
  cuil: string | null;
  payoutCbu: string | null;
  payoutAlias: string | null;
  payoutHolderName: string | null;
  verificationStatus: DeliveryVerificationStatus;
  balance: number;
  earnedTotal: number;
  cashCollectedTotal: number;
  lastPayoutAt: string | null;
}

// ─── Verificación de repartidores independientes (ADR-030) ──────────────────

export type DeliveryVerificationStatus = 'pending' | 'in_review' | 'approved' | 'rejected';

export type DeliveryDocumentType = 'dni_front' | 'dni_back' | 'selfie' | 'driver_license' | 'vehicle_insurance';

export interface DeliveryVerificationRequirement {
  type: DeliveryDocumentType;
  label: string;
  needsExpiry: boolean;
  document: {
    id: string;
    contentType: string;
    sizeBytes: number;
    originalName: string | null;
    expiresAt: string | null;
    expired: boolean;
    uploadedAt: string;
  } | null;
}

export interface DeliveryVerificationState {
  status: DeliveryVerificationStatus;
  rejectionReason: string | null;
  submittedAt: string | null;
  vehicleType: string;
  birthDate: string | null;
  cuil: string | null;
  requirements: DeliveryVerificationRequirement[];
  missing: string[];
  canSubmit: boolean;
}

export interface DeliveryVerificationAdminView extends DeliveryVerificationState {
  delivery: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
    licensePlate: string | null;
    createdAt: string;
  };
  verifiedAt: string | null;
  verifiedBy: string | null;
}
