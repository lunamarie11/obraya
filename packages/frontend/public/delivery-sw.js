/* ObraYa Delivery: service worker de avisos de pedidos (ver ADR-031).
   Solo maneja push y el toque en la notificación; no cachea nada. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'Nuevo pedido en ObraYa', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Nuevo pedido en ObraYa';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || 'Hay un pedido disponible para repartir.',
      icon: '/delivery-icons/icon-192.png',
      badge: '/delivery-icons/icon-192.png',
      tag: data.tag || 'obraya-order',
      renotify: true,
      requireInteraction: true,
      vibrate: [200, 100, 200],
      data: { url: data.url || '/delivery/orders' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/delivery/orders', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.startsWith(self.location.origin + '/delivery') && 'focus' in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
