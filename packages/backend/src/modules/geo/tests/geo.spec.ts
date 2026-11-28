import { ServiceUnavailableException } from '@nestjs/common';
import { GooglePlacesService } from '../google-places.service';
import { distanceKm, placeInAreas, normalizeGeoName } from '../geo.types';

// ADR-028 (rev. 19/11).
const almagroAddress = {
  id: 'ChIJ_addr_almagro_123',
  formattedAddress: 'Av. Corrientes 3800, C1194 CABA, Argentina',
  location: { latitude: -34.6036, longitude: -58.4208 },
  addressComponents: [
    { longText: '3800', types: ['street_number'] },
    { longText: 'Avenida Corrientes', types: ['route'] },
    { longText: 'Almagro', types: ['neighborhood', 'political'] },
    { longText: 'Comuna 5', types: ['sublocality_level_1', 'sublocality', 'political'] },
    { longText: 'Buenos Aires', types: ['locality', 'political'] },
    { longText: 'Ciudad Autónoma de Buenos Aires', types: ['administrative_area_level_1', 'political'] },
    { longText: 'C1194', types: ['postal_code'] },
  ],
};

describe('GooglePlacesService', () => {
  const config = (key?: string) => ({ get: () => key }) as any;
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('si Google rechaza la clave (403) se deshabilita un rato y no se vuelve a llamar', async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: false, status: 403, text: async () => 'PERMISSION_DENIED' });
    global.fetch = fetchMock as any;
    const service = new GooglePlacesService(config('k'));
    expect(service.isEnabled()).toBe(true);
    await expect(service.autocomplete('Corrientes 3800', 'address')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(service.isEnabled()).toBe(false);
    await expect(service.geocodeText('Corrientes 3800')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('un 400 de una búsqueda puntual no deshabilita el servicio', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 400, text: async () => 'bad' }) as any;
    const service = new GooglePlacesService(config('k'));
    await expect(service.autocomplete('Corrientes 3800', 'address')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(service.isEnabled()).toBe(true);
  });

  it('toGeoPlace: calle, CP, barrios y provincia desde los componentes de Google', () => {
    const geo = new GooglePlacesService(config('k')).toGeoPlace(almagroAddress as any);
    expect(geo).toEqual({
      placeId: 'ChIJ_addr_almagro_123',
      formattedAddress: 'Av. Corrientes 3800, C1194 CABA, Argentina',
      lat: -34.6036,
      lng: -58.4208,
      street: 'Avenida Corrientes 3800',
      postalCode: 'C1194',
      locality: 'Buenos Aires',
      province: 'Ciudad Autónoma de Buenos Aires',
      areaNames: ['Almagro', 'Comuna 5', 'Buenos Aires'],
    });
  });

  it('sin clave queda deshabilitado y no llama a Google', async () => {
    const svc = new GooglePlacesService(config(undefined));
    global.fetch = jest.fn() as any;
    expect(svc.isEnabled()).toBe(false);
    await expect(svc.getPlace('ChIJ_abcdefghij')).rejects.toThrow(ServiceUnavailableException);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('autocomplete de barrios pide solo tipos de zona, en Argentina y en español', async () => {
    const svc = new GooglePlacesService(config('k'));
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        suggestions: [
          {
            placePrediction: {
              placeId: 'ChIJ_almagro_x',
              text: { text: 'Almagro, CABA' },
              structuredFormat: { mainText: { text: 'Almagro' }, secondaryText: { text: 'CABA' } },
            },
          },
        ],
      }),
    }) as any;
    const res = await svc.autocomplete('alma', 'area', 'sess-1');
    expect(res).toEqual([{ placeId: 'ChIJ_almagro_x', text: 'Almagro, CABA', mainText: 'Almagro', secondaryText: 'CABA' }]);
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://places.googleapis.com/v1/places:autocomplete');
    const body = JSON.parse(init.body);
    expect(body).toEqual(
      expect.objectContaining({ input: 'alma', languageCode: 'es', includedRegionCodes: ['ar'], sessionToken: 'sess-1' }),
    );
    expect(body.includedPrimaryTypes).toContain('neighborhood');
    expect(init.headers['X-Goog-Api-Key']).toBe('k');
  });

  it('cachea el detalle de un lugar (no paga dos veces el mismo placeId)', async () => {
    const svc = new GooglePlacesService(config('k'));
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => almagroAddress }) as any;
    await svc.getPlace('ChIJ_addr_almagro_123');
    await svc.getPlace('ChIJ_addr_almagro_123');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('error de Google → ServiceUnavailable (no expone el detalle)', async () => {
    const svc = new GooglePlacesService(config('k'));
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403, text: async () => 'API key not valid' }) as any;
    await expect(svc.getPlace('ChIJ_otro_lugar_1')).rejects.toThrow('El buscador de direcciones no está disponible');
  });
});

describe('geo.types', () => {
  it('distanceKm: Obelisco → Almagro ≈ 3.6 km', () => {
    const d = distanceKm({ lat: -34.6037, lng: -58.3816 }, { lat: -34.6036, lng: -58.4208 });
    expect(d).toBeGreaterThan(3.4);
    expect(d).toBeLessThan(3.8);
  });

  it('placeInAreas: matchea barrio sin tildes/mayúsculas y respeta la provincia', () => {
    const place = { areaNames: ['Almagro', 'Comuna 5'], province: 'Ciudad Autónoma de Buenos Aires' };
    expect(placeInAreas(place, [{ placeId: 'a', name: 'almagro', province: 'Ciudad Autonoma de Buenos Aires' }])).toBe(true);
    expect(placeInAreas(place, [{ placeId: 'b', name: 'Almagro', province: 'Córdoba' }])).toBe(false);
    expect(placeInAreas(place, [{ placeId: 'c', name: 'Caballito', province: null }])).toBe(false);
    expect(placeInAreas(null, [{ placeId: 'a', name: 'Almagro', province: null }])).toBe(false);
  });

  it('normalizeGeoName', () => {
    expect(normalizeGeoName('  San   Martín ')).toBe('san martin');
  });
});
