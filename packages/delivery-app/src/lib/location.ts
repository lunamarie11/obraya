import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { API_URL } from './config';
import { KEYS } from './session';

// ADR-034: GPS en segundo plano mientras el repartidor está conectado. La
// tarea corre aunque la app esté cerrada y manda la posición al backend
// (PUT /delivery-orders/location, ADR-027/033) con el token guardado.
export const LOCATION_TASK = 'obraya-delivery-location';

// Se define al importar el módulo (lo importa app/_layout.tsx): el sistema
// puede despertar la app solo para correr la tarea.
TaskManager.defineTask(LOCATION_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const { locations } = data as { locations: Location.LocationObject[] };
  const last = locations?.[locations.length - 1];
  if (!last) return;
  await sendLocation(last).catch(() => undefined);
});

export async function sendLocation(loc: Location.LocationObject): Promise<void> {
  const token = await AsyncStorage.getItem(KEYS.access);
  if (!token) return;
  await fetch(`${API_URL}/delivery-orders/location`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      lat: loc.coords.latitude,
      lng: loc.coords.longitude,
      accuracy: loc.coords.accuracy ?? undefined,
      recordedAt: new Date(loc.timestamp).toISOString(),
    }),
  });
}

export type LocationPermission = 'background' | 'foreground' | 'denied';

export async function currentPermission(): Promise<LocationPermission> {
  const fg = await Location.getForegroundPermissionsAsync();
  if (fg.status !== 'granted') return 'denied';
  const bg = await Location.getBackgroundPermissionsAsync();
  return bg.status === 'granted' ? 'background' : 'foreground';
}

// Pide primero "mientras se usa" y después "siempre" (orden que exigen iOS
// y Android). Se llama recién después de la pantalla de explicación.
export async function requestPermissions(): Promise<LocationPermission> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return 'denied';
  const bg = await Location.requestBackgroundPermissionsAsync();
  return bg.status === 'granted' ? 'background' : 'foreground';
}

export async function startTracking(): Promise<boolean> {
  const permission = await currentPermission();
  if (permission === 'denied') return false;
  if (permission === 'foreground') {
    // Sin "siempre": al menos una posición ahora (con la app abierta).
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
    if (loc) await sendLocation(loc).catch(() => undefined);
    return false;
  }
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) return true;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.Balanced,
    timeInterval: 30_000,
    distanceInterval: 50,
    deferredUpdatesInterval: 30_000,
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.AutomotiveNavigation,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'ObraYa Delivery está conectado',
      notificationBody: 'Usamos tu ubicación para ofrecerte pedidos cercanos. Desconectate para apagarla.',
      notificationColor: '#f97316',
    },
  });
  return true;
}

export async function stopTracking(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK).catch(() => false)) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }
}

// Ubicación puntual (prueba de entrega, ADR-032). Sin permiso: vacío.
export async function quickPosition(): Promise<{ lat?: number; lng?: number }> {
  try {
    if ((await currentPermission()) === 'denied') return {};
    const loc = await Location.getLastKnownPositionAsync({ maxAge: 60_000 }) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
    return loc ? { lat: loc.coords.latitude, lng: loc.coords.longitude } : {};
  } catch {
    return {};
  }
}
