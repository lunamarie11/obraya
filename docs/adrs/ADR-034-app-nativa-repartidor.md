# ADR-034: App nativa del repartidor (ObraYa Delivery)

**Estado:** Aceptado
**Fecha:** 2026-11-29
**Decidido por:** Fundadores ObraYa (gap #7 del relevamiento de última milla del 28/11)

## Contexto

La web instalable del repartidor (ADR-031/033) cubre avisos, ofertas y
ubicación **mientras la app está abierta**. Dos cosas solo se resuelven con
una app nativa:

- **GPS en segundo plano:** el navegador deja de informar la ubicación al
  bloquear el celular o cambiar de app, así que la asignación por cercanía
  (ADR-033) pierde precisión.
- **Avisos confiables en iPhone:** en la web solo funcionan si el repartidor
  agrega la app a la pantalla de inicio.

## Decisión

### 1. App separada, no un modo de la app del comprador

Nueva app Expo en `packages/delivery-app` ("ObraYa Delivery",
`com.obraya.delivery`), con el mismo stack y las mismas versiones que
`packages/mobile` (Expo SDK 50, expo-router, React Query, ADR-005).

- Las tiendas revisan con lupa el **permiso de ubicación en segundo plano**:
  pedirlo en la app del comprador (que no lo necesita) complicaría su
  aprobación.
- Ficha propia en las tiendas: el repartidor busca "ObraYa Delivery".

### 2. Qué hace (primera versión)

- Login del repartidor (mismo JWT de ADR-026).
- **Pedidos:** botón Conectado, oferta con cuenta regresiva (ADR-033), lista
  de disponibles.
- **Mis pedidos:** etapas del viaje, entregar con código o foto (cámara
  nativa), no pude entregarlo, devolví al local (ADR-032).
- **Ganancias:** saldo, semana y movimientos (ADR-029).
- **Perfil:** estado de verificación, barrios, cerrar sesión.
- Registro, carga de documentos de verificación (ADR-030), barrios y datos
  de cobro se hacen en la web (`app.obraya.com.ar/delivery/...`) por ahora:
  la app los abre en el navegador.

### 3. GPS en segundo plano

`expo-location` + `expo-task-manager`. Solo mientras el repartidor está
**conectado**: al desconectarse se apaga. En Android se muestra la
notificación fija obligatoria ("ObraYa Delivery está usando tu ubicación").
Antes de pedir el permiso, una pantalla explica para qué se usa (requisito
de Google Play para ubicación en segundo plano). La tarea manda la posición
al endpoint existente (`PUT /delivery-orders/location`) con el token
guardado, como máximo cada ~30 s / 50 m.

### 4. Push nativo con Expo Push

El backend ya manda Web Push (ADR-031). Para la app nativa se usa el
**servicio de push de Expo** (`exp.host`), que entrega por FCM (Android) y
APNs (iPhone) con un solo token y sin SDK nuevo en el backend (un `fetch`):

- La app registra su `ExponentPushToken[...]` en
  `deliveries.expo_push_token` (`PUT /delivery-profile/push/native`).
- `DeliveryAlertsService` manda las ofertas y los pedidos nuevos también a
  ese token; cuenta como "recibió push" para no mandar el mail de respaldo.
  Si Expo responde `DeviceNotRegistered`, el token se borra.

### 5. Publicación (lo hace ObraYa, no el código)

- Cuenta de **Expo** (gratis) para compilar con EAS Build y para las
  credenciales de push.
- **Apple Developer Program** (USD 99/año) y **Google Play Console**
  (USD 25 una vez), a nombre de ObraYa.
- En Google Play hay que completar la declaración de ubicación en segundo
  plano (con un video corto del uso) y en App Store justificar el permiso
  "Siempre".
- Pasos detallados en `packages/delivery-app/README.md`.

## Consecuencias

- Un paquete más en el monorepo; el CI hace typecheck y lint igual que con
  `packages/mobile`.
- La web del repartidor sigue funcionando: el que no instala la app sigue
  trabajando como hasta ahora.

## Pendientes

- Carga de documentos y edición de barrios dentro de la app.
- Mostrar la ruta en un mapa dentro de la app.
