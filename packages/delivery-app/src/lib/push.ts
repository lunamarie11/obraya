import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

// ADR-034: push nativo por el servicio de Expo (FCM en Android, APNs en
// iPhone). El backend manda a deliveries.expo_push_token.

// Con la app abierta igual se muestra (las ofertas vencen rápido).
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false }),
});

async function ensureAndroidChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('offers', {
    name: 'Ofertas de pedidos',
    description: 'Pedidos que te ofrecemos con tiempo para aceptar',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    vibrationPattern: [0, 300, 150, 300],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync('orders', {
    name: 'Pedidos nuevos',
    description: 'Pedidos disponibles en tus barrios',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
  });
}

export type PushResult = 'on' | 'denied' | 'unavailable';

// Pide permiso, obtiene el token de Expo y se lo pasa al backend.
export async function registerForPush(): Promise<PushResult> {
  if (!Device.isDevice) return 'unavailable'; // emulador sin servicios de push
  await ensureAndroidChannels();
  const current = await Notifications.getPermissionsAsync();
  let status = current.status;
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return 'denied';

  const projectId = (Constants.expoConfig?.extra as any)?.eas?.projectId;
  if (!projectId || String(projectId).startsWith('COMPLETAR')) return 'unavailable';
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await api.put('/delivery-profile/push/native', { token });
  return 'on';
}

export async function unregisterPush(): Promise<void> {
  await api.put('/delivery-profile/push/native', { token: null }).catch(() => undefined);
}
