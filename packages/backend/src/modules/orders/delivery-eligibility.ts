import { FleetType, normalizePostalCode } from '../users/entities/company.entity';
import { GeoArea, placeInAreas } from '../geo/geo.types';
import { canVehicleCarry } from '../logistics/vehicle-capacity';
import { VehicleType } from '../logistics/entities/driver.entity';
import type { Order } from './entities/order.entity';

// ADR-028: ¿este repartidor independiente puede llevar este pedido? null = sí;
// si no, el motivo. Lo usan la lista de disponibles, el reclamo, los avisos
// (ADR-031) y las ofertas (ADR-033): siempre el mismo filtro.
export function deliveryIneligibilityReason(
  order: Pick<Order, 'fleetType' | 'deliveryGeo' | 'deliveryAddress' | 'totalWeightKg' | 'weightIncomplete'>,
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
  if (!canVehicleCarry(delivery.vehicleType, order as Order)) {
    return 'Tu vehículo no puede llevar este pedido';
  }
  return null;
}
