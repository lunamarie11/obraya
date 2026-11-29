import { api } from './api';

// ADR-031: avisos push al repartidor (Web Push estándar, sin SDK).

export type PushState =
  | 'unsupported' // el navegador no soporta push
  | 'ios-needs-install' // iPhone/iPad: solo funciona instalada en la pantalla de inicio
  | 'denied' // el repartidor bloqueó las notificaciones
  | 'off' // se puede activar
  | 'on'; // este navegador recibe avisos

const SW_URL = '/delivery-sw.js';
const SW_SCOPE = '/delivery/';

function isIos(): boolean {
  const ua = navigator.userAgent;
  if (/android/i.test(ua)) return false;
  // iPadOS se presenta como Mac: se reconoce por la pantalla táctil.
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
}

function supported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function getPushState(): Promise<PushState> {
  if (typeof window === 'undefined') return 'unsupported';
  if (isIos() && !isStandalone()) return 'ios-needs-install';
  if (!supported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration(SW_SCOPE);
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

function urlBase64ToBuffer(base64: string): ArrayBuffer {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

// Pide permiso, registra el service worker y le pasa la suscripción al backend.
export async function enablePush(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';

  const { data } = await api.get('/delivery-profile/push');
  if (!data?.publicKey) throw new Error('Los avisos no están disponibles en este momento');

  const reg = await navigator.serviceWorker.register(SW_URL, { scope: SW_SCOPE });
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToBuffer(data.publicKey),
    });
  }
  await api.post('/delivery-profile/push/subscriptions', sub.toJSON());
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  const reg = await navigator.serviceWorker.getRegistration(SW_SCOPE);
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await api.delete('/delivery-profile/push/subscriptions', { data: { endpoint: sub.endpoint } }).catch(() => undefined);
    await sub.unsubscribe();
  }
  return 'off';
}

// Si ya tenía avisos activos, re-envía la suscripción (por si el backend la
// borró o cambió de cuenta en este navegador).
export async function refreshPushSubscription(): Promise<void> {
  if (typeof window === 'undefined' || !supported() || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.getRegistration(SW_SCOPE);
  const sub = await reg?.pushManager.getSubscription();
  if (sub) await api.post('/delivery-profile/push/subscriptions', sub.toJSON()).catch(() => undefined);
}

// Sonido corto para un pedido nuevo con la página abierta (sin archivos).
export function playNewOrderSound(): void {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.18].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      osc.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.2, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.15);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.16);
    });
    setTimeout(() => ctx.close(), 600);
  } catch {
    // Sin audio disponible: no pasa nada.
  }
}
