import { resolveShipping } from '../shipping-resolver';
import { FleetType } from '../../users/entities/company.entity';
import type { GeoPlace } from '../../geo/geo.types';

// ADR-028 (rev. 19/11): barrios + distancia.
const origin = { placeId: 'local', address: 'Obelisco', lat: -34.6037, lng: -58.3816 };
const geo = (lat: number, lng: number, areaNames: string[] = ['Almagro']): GeoPlace => ({
  placeId: 'x', formattedAddress: '', lat, lng, street: null, postalCode: 'C1194',
  locality: 'Buenos Aires', province: 'Ciudad Autónoma de Buenos Aires', areaNames,
});
const almagro = geo(-34.6036, -58.4208); // ~3.6 km
const quilmes = geo(-34.7203, -58.2547, ['Quilmes']); // ~17 km

const company: any = {
  deliveryZones: null,
  shippingConfig: {
    origin,
    rings: [
      { id: 'r2', maxKm: 15, options: [{ type: FleetType.TERCERIZADA, shippingCost: 150000, promisedHours: 48 }] },
      { id: 'r1', maxKm: 5, options: [
        { type: FleetType.PROPIA, shippingCost: 50000, promisedHours: 24 },
        { type: FleetType.TERCERIZADA, shippingCost: 80000, promisedHours: 24 },
      ] },
    ],
    pickup: {
      enabled: true, address: 'Av. Corrientes 1234', hours: 'Lun a Vie 8 a 17', promisedHours: 2,
      areas: [{ placeId: 'alm', name: 'Almagro', province: 'Ciudad Autónoma de Buenos Aires' }],
    },
  },
};

describe('resolveShipping()', () => {
  it('usa el anillo más chico que cubre la distancia y suma retiro si el barrio está habilitado', () => {
    const r = resolveShipping(company, almagro, null)!;
    expect(r.zoneName).toBe('Hasta 5 km');
    expect(r.distanceKm).toBeGreaterThan(3);
    expect(r.options.map((o) => [o.type, o.shippingCost])).toEqual([
      [FleetType.PROPIA, 50000],
      [FleetType.TERCERIZADA, 80000],
      [FleetType.RETIRO_LOCAL, 0],
    ]);
    expect(r.options[2]).toEqual(expect.objectContaining({ pickupAddress: 'Av. Corrientes 1234', pickupHours: 'Lun a Vie 8 a 17' }));
  });

  it('fuera de todos los anillos y de los barrios de retiro → sin envío', () => {
    expect(resolveShipping(company, quilmes, null)).toBeNull();
  });

  it('retiro sin barrios limitados se ofrece a cualquiera', () => {
    const c = { ...company, shippingConfig: { ...company.shippingConfig, rings: [], pickup: { ...company.shippingConfig.pickup, areas: [] } } };
    const r = resolveShipping(c, quilmes, null)!;
    expect(r.options.map((o) => o.type)).toEqual([FleetType.RETIRO_LOCAL]);
    expect(r.zoneName).toBe('Retiro en el local');
  });

  it('sin ubicación de Google (caído) solo queda el retiro abierto a todos', () => {
    const c = { ...company, shippingConfig: { ...company.shippingConfig, pickup: { ...company.shippingConfig.pickup, areas: [] } } };
    expect(resolveShipping(c, null, null)!.options.map((o) => o.type)).toEqual([FleetType.RETIRO_LOCAL]);
    expect(resolveShipping(company, null, null)).toBeNull();
  });

  it('sin configuración nueva usa las zonas viejas por código postal', () => {
    const legacy: any = {
      shippingConfig: null,
      deliveryZones: [{ id: 'z', name: 'Almagro', zipCodes: ['1173'], fleetType: FleetType.PROPIA, shippingCost: 500, promisedHours: 24 }],
    };
    const r = resolveShipping(legacy, null, '1173')!;
    expect(r.zoneName).toBe('Almagro');
    expect(r.options[0]).toEqual(expect.objectContaining({ type: FleetType.PROPIA, shippingCost: 500 }));
  });
});
