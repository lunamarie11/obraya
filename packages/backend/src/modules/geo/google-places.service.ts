import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GeoArea, GeoPlace, PlaceSuggestion } from './geo.types';

interface AddressComponent {
  longText: string;
  shortText?: string;
  types: string[];
}

interface PlaceResponse {
  id: string;
  formattedAddress?: string;
  displayName?: { text: string };
  location?: { latitude: number; longitude: number };
  addressComponents?: AddressComponent[];
  types?: string[];
}

// Tipos de lugar que cuentan como "barrio/localidad" (para zonas).
const AREA_TYPES = [
  'neighborhood',
  'sublocality',
  'sublocality_level_1',
  'locality',
  'administrative_area_level_2',
];

const DETAILS_FIELDS = 'id,formattedAddress,displayName,location,addressComponents,types';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 5000;

// Ver ADR-028 (rev. 19/11): wrapper sobre Places API (New), llamado SIEMPRE
// desde el servidor con GOOGLE_MAPS_SERVER_API_KEY. Así la clave no se
// expone y las coordenadas que definen el costo de envío las pone Google, no
// el cliente. Sin clave el servicio queda deshabilitado: el checkout cae a la
// dirección manual y a las zonas viejas por código postal.
@Injectable()
export class GooglePlacesService {
  private readonly logger = new Logger(GooglePlacesService.name);
  private readonly apiKey?: string;
  private readonly cache = new Map<string, { at: number; value: unknown }>();

  constructor(private readonly config: ConfigService) {
    this.apiKey = this.config.get<string>('GOOGLE_MAPS_SERVER_API_KEY');
    if (!this.apiKey) {
      this.logger.warn('GooglePlacesService deshabilitado: falta GOOGLE_MAPS_SERVER_API_KEY');
    }
  }

  // Hasta cuándo se considera caído Google después de un rechazo (clave sin
  // permiso, API deshabilitada, cuota). Mientras tanto el checkout y la
  // cotización usan las zonas por código postal, sin gastar requests.
  private unavailableUntil = 0;
  private static readonly FAILURE_COOLDOWN_MS = 5 * 60 * 1000;

  isEnabled(): boolean {
    return !!this.apiKey && Date.now() >= this.unavailableUntil;
  }

  private markUnavailable() {
    this.unavailableUntil = Date.now() + GooglePlacesService.FAILURE_COOLDOWN_MS;
  }

  async autocomplete(
    input: string,
    kind: 'address' | 'area',
    sessionToken?: string,
  ): Promise<PlaceSuggestion[]> {
    const text = input.trim();
    if (!text || text.length < 2) return [];
    const body: Record<string, unknown> = {
      input: text,
      languageCode: 'es',
      regionCode: 'ar',
      includedRegionCodes: ['ar'],
      ...(sessionToken ? { sessionToken } : {}),
      // Sesgo hacia AMBA (lanzamiento, ver CLAUDE.md), sin excluir el resto.
      locationBias: {
        circle: { center: { latitude: -34.6037, longitude: -58.3816 }, radius: 50000 },
      },
      ...(kind === 'area' ? { includedPrimaryTypes: AREA_TYPES } : {}),
    };
    const data = await this.request<{ suggestions?: Array<{ placePrediction?: any }> }>(
      'POST',
      'https://places.googleapis.com/v1/places:autocomplete',
      body,
    );
    return (data.suggestions ?? [])
      .map((s) => s.placePrediction)
      .filter(Boolean)
      .map((p) => ({
        placeId: p.placeId,
        text: p.text?.text ?? '',
        mainText: p.structuredFormat?.mainText?.text ?? p.text?.text ?? '',
        secondaryText: p.structuredFormat?.secondaryText?.text ?? '',
      }));
  }

  // Dirección completa a partir del placeId elegido en el buscador.
  async getPlace(placeId: string, sessionToken?: string): Promise<GeoPlace> {
    const raw = await this.getDetails(placeId, sessionToken);
    return this.toGeoPlace(raw);
  }

  // Barrio/localidad elegido en el buscador de zonas.
  async getArea(placeId: string, sessionToken?: string): Promise<GeoArea> {
    const raw = await this.getDetails(placeId, sessionToken);
    const comps = raw.addressComponents ?? [];
    return {
      placeId: raw.id,
      name: raw.displayName?.text ?? comps[0]?.longText ?? '',
      province: comps.find((c) => c.types.includes('administrative_area_level_1'))?.longText ?? null,
    };
  }

  // Dirección escrita a mano (direcciones guardadas, clientes viejos):
  // la resuelve Google con Text Search. null si no encuentra nada.
  async geocodeText(address: string): Promise<GeoPlace | null> {
    const key = `text:${address.trim().toLowerCase()}`;
    const cached = this.fromCache<GeoPlace | null>(key);
    if (cached !== undefined) return cached;
    const data = await this.request<{ places?: PlaceResponse[] }>(
      'POST',
      'https://places.googleapis.com/v1/places:searchText',
      { textQuery: address, languageCode: 'es', regionCode: 'ar' },
      DETAILS_FIELDS.split(',').map((f) => `places.${f}`).join(','),
    );
    const first = data.places?.[0];
    const value = first?.location ? this.toGeoPlace(first) : null;
    this.toCache(key, value);
    return value;
  }

  private async getDetails(placeId: string, sessionToken?: string): Promise<PlaceResponse> {
    const key = `place:${placeId}`;
    const cached = this.fromCache<PlaceResponse>(key);
    if (cached) return cached;
    const url = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
    url.searchParams.set('languageCode', 'es');
    url.searchParams.set('regionCode', 'ar');
    if (sessionToken) url.searchParams.set('sessionToken', sessionToken);
    const data = await this.request<PlaceResponse>('GET', url.toString(), undefined, DETAILS_FIELDS);
    this.toCache(key, data);
    return data;
  }

  toGeoPlace(raw: PlaceResponse): GeoPlace {
    const comps = raw.addressComponents ?? [];
    const of = (type: string) => comps.find((c) => c.types.includes(type))?.longText ?? null;
    const route = of('route');
    const number = of('street_number');
    const areaNames = [
      ...new Set(
        comps
          .filter((c) => c.types.some((t) => AREA_TYPES.includes(t)))
          .map((c) => c.longText),
      ),
    ];
    return {
      placeId: raw.id,
      formattedAddress: raw.formattedAddress ?? '',
      lat: raw.location?.latitude ?? 0,
      lng: raw.location?.longitude ?? 0,
      street: route ? [route, number].filter(Boolean).join(' ') : null,
      postalCode: of('postal_code'),
      locality: of('locality') ?? of('administrative_area_level_2'),
      province: of('administrative_area_level_1'),
      areaNames,
    };
  }

  private async request<T>(method: 'GET' | 'POST', url: string, body?: unknown, fieldMask?: string): Promise<T> {
    if (!this.apiKey || !this.isEnabled()) {
      throw new ServiceUnavailableException('El buscador de direcciones no está disponible');
    }
    const headers: Record<string, string> = { 'X-Goog-Api-Key': this.apiKey };
    if (body) headers['Content-Type'] = 'application/json';
    if (fieldMask) headers['X-Goog-FieldMask'] = fieldMask;
    let res: Response;
    try {
      res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    } catch (err) {
      this.logger.warn(`Google Places no respondió: ${(err as Error).message}`);
      this.markUnavailable();
      throw new ServiceUnavailableException('El buscador de direcciones no está disponible');
    }
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      this.logger.warn(`Google Places ${res.status}: ${detail.slice(0, 300)}`);
      // 401/403 (sin permiso), 429 (cuota) y 5xx: Google no está usable.
      // Un 400/404 es un problema de esa búsqueda puntual, no del servicio.
      if (res.status === 401 || res.status === 403 || res.status === 429 || res.status >= 500) {
        this.markUnavailable();
      }
      throw new ServiceUnavailableException('El buscador de direcciones no está disponible');
    }
    return (await res.json()) as T;
  }

  private fromCache<T>(key: string): T | undefined {
    const hit = this.cache.get(key);
    if (!hit) return undefined;
    if (Date.now() - hit.at > CACHE_TTL_MS) {
      this.cache.delete(key);
      return undefined;
    }
    return hit.value as T;
  }

  private toCache(key: string, value: unknown) {
    if (this.cache.size >= CACHE_MAX) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, { at: Date.now(), value });
  }
}
