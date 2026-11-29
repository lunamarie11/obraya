# ADR-031: Avisos de pedidos nuevos a repartidores independientes

**Estado:** Aceptado
**Fecha:** 2026-11-29
**Decidido por:** Fundadores ObraYa (gap #2 del relevamiento de última milla del 28/11)

## Contexto

El repartidor independiente (ADR-026) usa la web (`/delivery/orders`). Para
enterarse de un pedido nuevo tenía que tener la página abierta y refrescar:
nadie le avisaba. El token FCM de `deliveries.fcm_token` existía pero nunca
se cargaba ni se usaba. Firebase está configurado en producción solo para
la app móvil del comprador.

## Decisión

### 1. Conectado / desconectado

`deliveries.is_available` (que existía sin uso) pasa a ser el botón
"Conectado" del repartidor. Solo se avisa a los conectados. Ver y tomar
pedidos no depende de estar conectado (si abre la app, puede trabajar).

### 2. A quién se avisa

Cuando un pedido queda disponible para repartidores independientes (pasa a
Despachado con envío tercerizado, o un repartidor lo libera), se avisa a
cada repartidor que:

- está activo, conectado y con verificación aprobada sin documentos vencidos
  (ADR-030);
- trabaja en el barrio o código postal del pedido y su vehículo lo puede
  llevar (ADR-028).

Es exactamente el mismo filtro que el listado de pedidos disponibles: si le
llega el aviso, el pedido le aparece.

### 3. Por qué canal

1. **Web Push estándar (VAPID)**, no Firebase: funciona en Chrome/Android y
   en iPhone si agrega ObraYa Delivery a la pantalla de inicio (iOS 16.4+).
   El navegador guarda la suscripción (`delivery_push_subscriptions`, puede
   tener varias: celular y compu). El backend la usa con la librería
   `web-push@3.6.7` (única dependencia nueva, chica y estable). Las claves
   VAPID se generan una vez y viven en Secrets Manager
   (`obraya/<env>/web-push-vapid`); el deploy las sincroniza. Se eligió sobre
   el SDK web de Firebase porque no requiere configurar nada en la consola de
   Firebase ni sumar el SDK al frontend.
2. **Mail de respaldo** si el repartidor no tiene ninguna suscripción push
   activa, como máximo uno cada 15 minutos (`last_order_alert_email_at`) para
   no llenarle la casilla.
3. **Con la página abierta:** la lista de disponibles se actualiza sola cada
   20 segundos y suena un aviso cuando aparece un pedido nuevo.

Las suscripciones que el navegador da de baja (HTTP 404/410) se borran solas.

### 4. Contenido del aviso

"Nuevo pedido en Almagro · Ganás $800 · 100 kg". No se manda la dirección
exacta (se ve en la pantalla bloqueada); toca el aviso y abre la lista.

## Consecuencias

- Requiere crear el secreto VAPID en Secrets Manager (hecho al implementar)
  y que el deploy lo copie a `.env.backend`.
- Los avisos salen en segundo plano y nunca bloquean el cambio de estado del
  pedido.
- Se arma el filtro de elegibilidad para cada repartidor conectado en cada
  pedido; con cientos de repartidores habrá que pasar a una cola (Bull, ya
  previsto en ADR-001).

## Pendiente (siguientes pasos)

- Ofrecer el pedido primero al más cercano y escalar si no acepta (hoy se
  avisa a todos los elegibles a la vez y gana el primero que lo toma, igual
  que el reclamo atómico de ADR-017).
- App nativa o PWA completa con GPS en segundo plano.
