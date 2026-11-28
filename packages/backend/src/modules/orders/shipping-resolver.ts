import {
  Company,
  DeliveryOption,
  FleetType,
  resolveDeliveryZone,
} from '../users/entities/company.entity';
import { GeoPlace, distanceKm, placeInAreas } from '../geo/geo.types';

export interface ResolvedShipping {
  zoneName: string;
  options: DeliveryOption[];
  distanceKm: number | null;
}

// Ver ADR-028 (rev. 19/11). Única fuente de verdad de qué opciones de envío
// tiene un comprador: la usan la cotización pública y OrdersService.create
// (que nunca confía en lo que mande el cliente).
//
// 1. Si el comercio configuró envíos con Google (shippingConfig con origen):
//    - envío: el anillo de distancia más chico que cubre la dirección;
//    - retiro: si está activo y la dirección cae en sus barrios (o no limitó
//      barrios).
// 2. Si no, zonas viejas por código postal (respaldo hasta que reconfigure).
export function resolveShipping(
  company: Pick<Company, 'shippingConfig' | 'deliveryZones'> | null | undefined,
  geo: GeoPlace | null,
  postalCode: string | null | undefined,
): ResolvedShipping | null {
  const config = company?.shippingConfig;
  if (config?.origin) {
    const options: DeliveryOption[] = [];
    let zoneName = '';
    let distance: number | null = null;

    if (geo) {
      distance = distanceKm(config.origin, geo);
      const ring = [...(config.rings ?? [])]
        .sort((a, b) => a.maxKm - b.maxKm)
        .find((r) => distance! <= r.maxKm);
      if (ring) {
        options.push(...ring.options.filter((o) => o.type !== FleetType.RETIRO_LOCAL));
        zoneName = `Hasta ${ring.maxKm} km`;
      }
    }

    const pickup = config.pickup;
    if (pickup?.enabled && pickup.address && (!pickup.areas?.length || placeInAreas(geo, pickup.areas))) {
      options.push({
        type: FleetType.RETIRO_LOCAL,
        shippingCost: 0,
        promisedHours: pickup.promisedHours ?? 0,
        pickupAddress: pickup.address,
        pickupHours: pickup.hours ?? null,
      });
      if (!zoneName) zoneName = 'Retiro en el local';
    }

    return options.length ? { zoneName, options, distanceKm: distance } : null;
  }

  const zone = resolveDeliveryZone(company?.deliveryZones, postalCode ?? geo?.postalCode);
  return zone?.options.length ? { zoneName: zone.name, options: zone.options, distanceKm: null } : null;
}
