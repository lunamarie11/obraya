import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

// Sesión del repartidor (JWT de ADR-026). En AsyncStorage: la tarea de GPS en
// segundo plano lee el token de acá.
export interface DeliverySession {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  vehicleType?: string;
}

export const KEYS = {
  access: 'deliveryAccessToken',
  refresh: 'deliveryRefreshToken',
  user: 'deliveryUser',
} as const;

type Listener = (s: DeliverySession | null) => void;
const listeners = new Set<Listener>();

export async function saveSession(data: { accessToken: string; refreshToken: string; delivery: DeliverySession }) {
  await AsyncStorage.multiSet([
    [KEYS.access, data.accessToken],
    [KEYS.refresh, data.refreshToken],
    [KEYS.user, JSON.stringify(data.delivery)],
  ]);
  listeners.forEach((l) => l(data.delivery));
}

export async function clearSession() {
  await AsyncStorage.multiRemove([KEYS.access, KEYS.refresh, KEYS.user]);
  listeners.forEach((l) => l(null));
}

export async function getSession(): Promise<DeliverySession | null> {
  const raw = await AsyncStorage.getItem(KEYS.user);
  return raw ? (JSON.parse(raw) as DeliverySession) : null;
}

// `ready` = ya se leyó del almacenamiento.
export function useSession(): { session: DeliverySession | null; ready: boolean } {
  const [state, setState] = useState<{ session: DeliverySession | null; ready: boolean }>({ session: null, ready: false });
  useEffect(() => {
    let alive = true;
    getSession().then((s) => alive && setState({ session: s, ready: true }));
    const l: Listener = (s) => setState({ session: s, ready: true });
    listeners.add(l);
    return () => {
      alive = false;
      listeners.delete(l);
    };
  }, []);
  return state;
}
