// Ver ADR-028 (rev. 19/11): todo lo geográfico sale de Google Places (API
// New), nunca de lo que tipea el usuario.

// Una dirección resuelta por Google.
export interface GeoPlace {
  placeId: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  street: string | null;
  postalCode: string | null;
  locality: string | null;
  province: string | null;
  // Nombres de barrio/localidad/partido que contienen la dirección (para
  // matchear contra los barrios elegidos por comercios y repartidores).
  areaNames: string[];
}

// Un barrio/localidad elegido desde el buscador de Google.
export interface GeoArea {
  placeId: string;
  name: string;
  province: string | null;
}

export interface PlaceSuggestion {
  placeId: string;
  text: string;
  mainText: string;
  secondaryText: string;
}

export function normalizeGeoName(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// ¿La dirección cae en alguno de estos barrios? Mismo nombre (sin tildes ni
// mayúsculas) y misma provincia cuando ambos la tienen (evita confundir
// "San Martín" de distintas provincias).
export function placeInAreas(
  place: Pick<GeoPlace, 'areaNames' | 'province'> | null | undefined,
  areas: GeoArea[] | null | undefined,
): boolean {
  if (!place || !areas?.length) return false;
  const names = new Set(place.areaNames.map(normalizeGeoName));
  const province = normalizeGeoName(place.province);
  return areas.some((a) => {
    if (!names.has(normalizeGeoName(a.name))) return false;
    const ap = normalizeGeoName(a.province);
    return !ap || !province || ap === province;
  });
}

// Distancia en línea recta (km) entre dos coordenadas de Google.
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 100) / 100;
}
