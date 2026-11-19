import { VehicleType } from './entities/driver.entity';

// Ver ADR-028: cuánto peso puede llevar cada vehículo, en kg. Valores
// acordados con el negocio el 19/11/2026.
export const VEHICLE_CAPACITY_KG: Record<VehicleType, number> = {
  [VehicleType.A_PIE]: 5,
  [VehicleType.BICICLETA]: 10,
  [VehicleType.MOTO]: 25,
  [VehicleType.AUTO]: 150,
  [VehicleType.CAMIONETA]: 800,
  [VehicleType.CAMION]: Number.POSITIVE_INFINITY,
};

// Un pedido con algún producto sin peso cargado se trata como "grande":
// solo lo lleva un vehículo de esta capacidad o más (auto en adelante).
export const LARGE_ORDER_MIN_CAPACITY_KG = 150;

export interface OrderLoad {
  totalWeightKg?: number | string | null;
  weightIncomplete?: boolean | null;
}

// vehicle null/undefined = repartidor interno sin vehículo cargado: es flota
// de la empresa y decide el comercio, así que no se filtra.
export function canVehicleCarry(vehicle: VehicleType | null | undefined, load: OrderLoad): boolean {
  if (!vehicle) return true;
  const capacity = VEHICLE_CAPACITY_KG[vehicle];
  if (capacity === undefined) return true;
  const weight = Number(load.totalWeightKg ?? 0);
  if (weight > capacity) return false;
  if (load.weightIncomplete && capacity < LARGE_ORDER_MIN_CAPACITY_KG) return false;
  return true;
}
