import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_URL } from './config';
import { KEYS, clearSession, saveSession, type DeliverySession } from './session';

// Cliente de la API para el repartidor: siempre con su JWT (ADR-026) y
// refresh automático ante un 401.
export const api = axios.create({ baseURL: API_URL, headers: { 'Content-Type': 'application/json' }, timeout: 20_000 });

api.interceptors.request.use(async (config) => {
  const token = await AsyncStorage.getItem(KEYS.access);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && original && !original._retry && !String(original.url).includes('/delivery-auth/')) {
      original._retry = true;
      const refreshToken = await AsyncStorage.getItem(KEYS.refresh);
      if (refreshToken) {
        try {
          const { data } = await axios.post(`${API_URL}/delivery-auth/refresh`, { refreshToken });
          await AsyncStorage.setItem(KEYS.access, data.accessToken);
          if (data.refreshToken) await AsyncStorage.setItem(KEYS.refresh, data.refreshToken);
          original.headers.Authorization = `Bearer ${data.accessToken}`;
          return api(original);
        } catch {
          // sigue al cierre de sesión
        }
      }
      await clearSession();
    }
    return Promise.reject(error);
  },
);

export async function login(email: string, password: string): Promise<DeliverySession> {
  const { data } = await api.post('/delivery-auth/login', { email: email.trim().toLowerCase(), password });
  const delivery = (data.delivery ?? data.user) as DeliverySession;
  await saveSession({ accessToken: data.accessToken, refreshToken: data.refreshToken, delivery });
  return delivery;
}

export function apiError(err: any, fallback: string): string {
  const msg = err?.response?.data?.message;
  if (Array.isArray(msg)) return msg.join('. ');
  if (typeof msg === 'string') return msg;
  if (err?.message === 'Network Error') return 'Sin conexión. Revisá los datos o el wifi.';
  return fallback;
}

export const formatARS = (cents: number) =>
  `$${(cents / 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
