# ObraYa - Registro de Cambios y Decisiones

Cada cambio importante del proyecto se documenta aqui. Las decisiones arquitectonicas formales van en `docs/adrs/`.

---

## [0.44.0] - 2026-11-29

### Feature: asignación automática de pedidos por ofertas (ver ADR-033)

- **Ofertas en cascada:** cuando un pedido queda disponible se le ofrece a
  un repartidor por vez, con 60 segundos para aceptar (push "Te ofrecemos
  un pedido" + tarjeta con cuenta regresiva). Si rechaza o vence, pasa al
  siguiente; después de 5 ofertas, o si no hay a quién, queda abierto para
  todos (modo anterior). Nunca se le vuelve a ofrecer a quien ya lo tuvo.
- **Prioridad:** app abierta y más cerca del local del comercio primero;
  después quien tiene avisos push; a igualdad, quien hace más que no recibe
  un pedido.
- Mientras se le ofrece a alguien, el pedido no aparece en la lista de los
  demás ni lo pueden reclamar. Transiciones atómicas: aceptar justo al
  vencer no se pisa con el vencimiento.
- **Ubicación del repartidor:** la web informa su posición cada ~30 s
  mientras está conectado y con la app abierta.
- Configurable: `AUTO_ASSIGN_ENABLED`, `AUTO_ASSIGN_OFFER_SECONDS`,
  `AUTO_ASSIGN_MAX_OFFERS`. Vencimientos revisados cada 5 s por el backend.
- Endpoints `GET /delivery-orders/offers/active`,
  `POST /delivery-orders/offers/:id/accept|reject`. Migración
  `1790870000000-DeliveryOffers`.

## [0.43.0] - 2026-11-29

### Feature: etapas del viaje, prueba de entrega y entrega fallida (ver ADR-032)

- **Etapas del viaje** para pedidos con repartidor independiente
  (`orders.delivery_stage`): lo tomó → retirado del local (en camino) →
  llegando → entregado, o no entregado → devuelto al local. El comprador
  recibe push al salir y al llegar; el comercio ve cada etapa con su hora.
  Una vez retirado ya no se puede soltar.
- **Código de entrega de 4 dígitos** por pedido: lo ven el comprador (en
  "Mis pedidos" y en el mail de despacho) y el comercio, nunca el
  repartidor. Para cerrar la entrega hay que ingresarlo; 5 intentos y
  después solo con foto.
- **Entrega sin código:** foto + quién lo recibió, en el bucket privado.
  Se guarda la ubicación del repartidor y la distancia a la dirección.
- **Entrega fallida** con motivo (ausente, dirección incorrecta, rechazo,
  acceso inseguro, otro) y foto opcional; sin ganancia ni efectivo. El
  repartidor o el comercio registran la devolución y el comercio puede
  **volver a despachar** (otro repartidor, mismo código, se avisa a la zona).
- **El comercio ya no puede marcar Entregado** un pedido de un repartidor
  independiente (salteaba la prueba y el repartidor no cobraba), y no se
  ofrece "Cancelar" en pedidos despachados (ya facturados).
- Pantallas: acciones por etapa para el repartidor (llamar al comprador,
  estoy llegando, entregar con código o foto, no pude entregarlo), código y
  seguimiento para el comprador (se actualiza solo), y panel de entrega en
  el detalle del pedido del comercio.
- Migración `1790860000000-DeliveryStagesAndProof` (da código a los pedidos
  abiertos).

## [0.42.0] - 2026-11-29

### Feature: avisos de pedidos nuevos a repartidores (ver ADR-031)

- **Conectado / desconectado:** el repartidor elige si quiere recibir avisos
  (`PUT /delivery-profile/availability`). Ver y tomar pedidos no depende de eso.
- **Aviso cuando un pedido queda disponible** (pasa a Despachado con envío
  tercerizado, o un repartidor lo libera) a cada repartidor conectado,
  verificado, de esa zona y con vehículo que lo puede llevar: el mismo
  filtro que la lista de disponibles. "Nuevo pedido en Almagro · Ganás $800 ·
  100 kg", sin la dirección exacta.
- **Web Push estándar (VAPID)** con `web-push@3.6.7` (dependencia nueva):
  service worker `/delivery-sw.js`, suscripciones por navegador
  (`delivery_push_subscriptions`), bajas automáticas cuando el navegador las
  invalida. Solo se aceptan servicios de push reales (Google, Mozilla,
  Apple, Microsoft). Claves en Secrets Manager
  (`obraya/production/web-push-vapid`), sincronizadas por el deploy.
- **ObraYa Delivery instalable** (manifiesto + íconos): en iPhone hace falta
  agregarla a la pantalla de inicio para recibir avisos.
- **Mail de respaldo** si no tiene push activo, como máximo uno cada 15
  minutos.
- **Con la pantalla abierta:** la lista se actualiza sola cada 20 segundos,
  suena un aviso y el pedido nuevo aparece resaltado.
- Migración `1790850000000-DeliveryPushAlerts`.

## [0.41.0] - 2026-11-29

### Feature: verificación de repartidores independientes (ver ADR-030)

- **Sin verificación aprobada no se reparte:** el repartidor no ve pedidos y
  el servidor rechaza el reclamo (403). Estados `pending` → `in_review` →
  `approved` / `rejected` (con motivo). Los repartidores existentes quedan en
  `pending`.
- **Qué se pide:** fecha de nacimiento (18+), CUIL (con dígito verificador),
  DNI frente y dorso, selfie con el DNI; con vehículo a motor, además
  licencia y seguro con vencimiento. Si vencen, deja de ver pedidos hasta
  subir el vigente. Cambiar un documento de un aprobado lo vuelve a revisión.
- **Archivos:** JPG, PNG, WEBP o PDF hasta 8 MB, validados por contenido.
  Se guardan en un **bucket S3 privado nuevo** (`obraya-private-docs-production`,
  `infra/terraform/private_docs.tf`), sin URL pública; el backend se los
  devuelve solo al SuperAdmin y registra quién vio cada uno.
- **Repartidor:** pantalla `/delivery/verification` y aviso en la de pedidos
  con el motivo del bloqueo.
- **ObraYa:** en `/superadmin/deliveries`, columna y filtro "Para verificar",
  visor de documentos dentro del panel, aprobar o rechazar/suspender con
  motivo. Mails: aviso a `ADMIN_NOTIFICATION_EMAIL` cuando alguien manda su
  documentación, y al repartidor cuando se aprueba o rechaza.
- Migración `1790840000000-DeliveryVerification`. Política de privacidad
  actualizada con este tratamiento de datos.

### Infra

- **`terraform apply` ya no puede recrear el servidor de producción por
  accidente:** la instancia tomaba "la última AMI de Amazon Linux" y, como
  AWS publicó una nueva, el plan quería reemplazarla (con la base de datos
  adentro). Ahora `ami` y `user_data` se ignoran; actualizarlos es una
  decisión explícita.
- **Deploys en cola:** el workflow de deploy tiene `concurrency`, así dos
  pushes seguidos no se pisan.
- El deploy sincroniza `AWS_S3_PRIVATE_BUCKET` en el servidor.

## [0.40.0] - 2026-11-29

### Feature: ganancias y liquidación de repartidores independientes (ver ADR-029)

- **Libro de movimientos por repartidor** (`delivery_ledger_entries`): cada
  entrega suma la ganancia del envío; si el pedido era en efectivo, resta lo
  que el repartidor le cobró al comprador. Saldo positivo = ObraYa le debe;
  negativo = tiene que depositar efectivo. Idempotente por pedido.
- **Ganancia = costo de envío − comisión de ObraYa sobre el envío**
  (`DELIVERY_PLATFORM_FEE_PERCENT`, default 0). Foto en el pedido
  (`orders.delivery_earning_amount`, `delivery_platform_fee_amount`).
- **Neto del comercio:** si el pedido lo entregó un repartidor independiente,
  el envío ya no se suma a `netAmountToCompany` (también en el webhook de
  Mercado Pago).
- **Repartidor:** ve cuánto gana y cuánto efectivo cobra en cada pedido
  antes de tomarlo; nueva pantalla `/delivery/earnings` con saldo, ganancias
  de la semana, movimientos y datos de cobro (CUIL, titular, CBU/CVU o alias).
  Endpoints `GET /delivery-profile/earnings` y `PUT /delivery-profile/payout-info`.
- **ObraYa (SuperAdmin):** `/superadmin/deliveries` con el saldo de cada
  repartidor, su cuenta para transferir y el registro de pagos, depósitos de
  efectivo y ajustes (con referencia y autor). No deja pagar más que el saldo
  a favor ni registrar depósitos mayores a la deuda. Endpoints
  `GET /admin/deliveries/balances`, `GET /admin/deliveries/:id/ledger`,
  `POST /admin/deliveries/:id/settlements`.
- Migración `1790830000000-DeliveryEarningsLedger`.

### Fixes

- **El repartidor no podía cargar sus barrios** (desde 0.38.0): el cliente
  API no mandaba el token de repartidor a `/delivery-profile`, daba 401 y lo
  mandaba al login de empresas. En producción no llegó a pasarle a nadie.
- **Error de hidratación** en las pantallas del repartidor (la sesión se leía
  de `localStorage` durante el render del servidor).
- **El middleware no protegía páginas nuevas del superadmin** (lista fija de
  rutas): ahora exige rol SuperAdmin para todo `/superadmin/*`.

## [0.39.0] - 2026-11-28

### Feature: envíos ubicados con Google (revisión de ADR-028)

- **Buscador de direcciones con Google Places** (`modules/geo`, proxy
  público `/public/places`, la clave nunca llega al navegador). Se usa en el
  checkout, en la configuración de envíos del comercio y en los barrios de
  los repartidores.
- **Envíos por distancia:** el comercio carga la dirección del local y
  distancias ("hasta X km") con flota propia y/o tercerizada, costo y tiempo;
  más retiro en el local, opcionalmente para ciertos barrios
  (`companies.shipping_config`, `PUT /companies/:id/shipping-config`).
  Las zonas por código postal siguen como respaldo hasta reconfigurar.
- **Repartidores independientes por barrio** (`deliveries.areas`) en vez de
  códigos postales; se elimina `GET /public/delivery-areas`.
- El pedido guarda la ubicación de Google (`orders.delivery_geo`). Las
  columnas nuevas van en la misma migración
  `1790820000000-ShippingOptionsWeightAndDeliveryZones` (no había llegado a
  producción).
- **Respaldo si Google falla:** ante 401/403/429/5xx el buscador se apaga 5
  minutos, la cotización y el pedido usan las zonas por CP y el checkout
  vuelve a pedir el código postal.
- **Requiere** habilitar Places API (New) en la clave del servidor (ver
  `.env.example`).

### Fix: banners de promociones del home (500 en `/public/promotions`)

- La query usaba el nombre de propiedad `scheduledDiscount` dentro de SQL
  crudo y Postgres buscaba la columna `scheduleddiscount`, que no existe.
  Fallaba siempre en producción desde que se agregó el endpoint. Ahora usa
  `scheduled_discount`.

## [0.38.0] - 2026-11-19

### Feature: envíos por zona, peso y vehículo (bugs #11 y #12 de QA del 18/11, ver ADR-028)

- **Zonas con varias opciones (#12):** cada zona tiene códigos postales y una
  o varias opciones (flota propia, tercerizada, retiro en el local), cada una
  con costo y tiempo; el retiro lleva dirección y horario. No se puede guardar
  una zona sin códigos postales ni sin opciones. Migración
  `1790820000000-ShippingOptionsWeightAndDeliveryZones` convierte las zonas
  viejas (una opción) y `Company` normaliza al leer.
- **Checkout:** el comprador elige la opción por vendedor; el pedido guarda
  `fleet_type`, `pickup_info`, `total_weight_kg` y `weight_incomplete`. El
  servidor valida la opción contra la zona y toma el costo de ahí.
- **Peso por producto:** `products.weight_kg` (alta, edición e importador con
  la columna "Peso (kg)"). El backoffice avisa los productos sin peso.
- **Vehículos:** nuevo tipo Camión. Capacidad: a pie 5 kg, bici 10, moto 25,
  auto 150, camioneta 800, camión sin límite. Pedido con productos sin peso =
  grande (auto en adelante).
- **Quién ve cada pedido (#11):** retiro → ningún repartidor; flota propia →
  solo repartidores internos; tercerizada → delivery independientes de esa
  zona con vehículo suficiente (y los internos como respaldo). El claim valida
  lo mismo que el listado. Si ningún independiente puede, el detalle del
  pedido avisa al comercio.
- **Delivery independientes:** eligen sus zonas en la app
  (`GET /delivery-profile`, `PUT /delivery-profile/zones`,
  `GET /public/delivery-areas`). Sin zonas no ven pedidos.
- **Comprobante (#11):** mail de comprobante de compra al crear el pedido;
  la factura AFIP (tipo, número, CAE) se muestra en "Mis pedidos" y en los
  mails. Retiro: "Listo para retirar" en mail, push y seguimiento.
## [0.37.6] - 2026-11-19

### Seguridad: acceso entre empresas en /companies/:id, invitaciones SuperAdmin y precios

- **Ninguna ruta `/companies/:id` verificaba que la empresa fuera la del
  usuario logueado.** Un Admin de cualquier comercio podía ver los datos de
  otro (incluidos los bancarios), **cambiarle el CBU**, modificar sus zonas,
  ver sus usuarios o **invitarse como Admin**. Ahora todas exigen que `:id`
  sea la empresa del usuario (SuperAdmin queda exceptuado).
- **Una empresa podía invitar usuarios con rol SuperAdmin** (acceso total a
  la plataforma). `InviteUserDto` ya no acepta ese rol.
- `PricesService.setPrice`: si el producto no tenía precio, se creaba sin
  validar la empresa (se podía poner precio a productos de otro comercio).
- Pendiente: revisar en producción si hubo cambios de CBU, usuarios
  SuperAdmin o invitaciones sospechosas.

---

## [0.37.5] - 2026-11-19

### Seguridad: el precio de los pedidos del comprador se calcula en el servidor

- `OrdersService.createForBuyer` usaba el `unitPrice` que mandaba el
  navegador: cualquier comprador podía crear (y pagar por Mercado Pago) un
  pedido al precio que quisiera, o con productos de otra empresa. Ahora
  precio, descuento, nombre y SKU salen de la base (producto activo de esa
  empresa + `PricesService.resolve` B2C con descuentos por volumen y
  promociones vigentes). Producto ajeno/inactivo, variante inválida o sin
  precio → 400 y no se crea el pedido. El alta manual de pedidos desde el
  backoffice (`POST /orders`, del propio comercio) no cambia.
- Pendiente: revisar en producción si hubo pedidos con precios distintos a
  los de lista.

---

## [0.37.4] - 2026-11-19

### Fix: mails de estado del pedido (bug #10 de QA del 18/11)

- Nueva plantilla HTML (`email/order-email.template.ts`) para Aceptado,
  En preparación, Despachado, Entregado y Cancelado: logo, `lang="es"` y
  textos con acentos (Gmail dejaba de ofrecer "Traducir"), saludo con el
  nombre del comprador, detalle de productos/cantidades/envío/total,
  comercio que vendió, dirección de entrega o "Retiro en el local", fecha y
  hora en horario de Argentina, botón "Ver mi pedido" y, en Entregado,
  "Calificar al vendedor" (lleva a `/my-orders/:id#calificar`). Cancelado
  incluye el motivo. Los datos cargados por usuarios se escapan.
- Remitente con nombre visible "ObraYa" (antes "no-reply") y Reply-To al
  mail de soporte. Nueva variable opcional `SUPPORT_EMAIL`: si está vacía
  el mail sale sin línea de contacto ni Reply-To (hoy `obraya.com.ar` no
  tiene casillas de entrada, así que no se usa ninguna dirección por
  defecto).
- **Bug encontrado de paso:** cuando un delivery independiente marcaba un
  pedido como Entregado (`markDeliveredByDelivery`, ADR-026), al comprador no
  le llegaba ni push ni mail. Ahora ambos flujos usan el mismo
  `OrdersService.notifyBuyer()`.

---

## [0.37.3] - 2026-11-19

### Fix: carga y edición de productos (bugs #2, #5, #6 y #8 de QA del 18/11)

- **#2 Precio en la tarjeta (backoffice):** `GET /products` devuelve
  `currentPrice` (centavos, precio B2C activo a nivel producto, una sola
  query vía `PricesService.findCurrentPrices`). La tarjeta lo muestra o avisa
  "Sin precio cargado".
- **#5 Pestaña B2B:** se saca de la pantalla de precios. Regla comercial:
  todos los precios van con IVA incluido y la tienda solo usa B2C. El tipo
  `B2B` sigue existiendo en la API y la base (sin migración) por si se
  retoma un canal mayorista.
- **#6 Fotos y precio al crear:** la pantalla "Nuevo producto" permite
  cargar fotos (con vista previa) y el precio de venta en el mismo paso. Se
  suben después de crear el producto; si alguno falla, el producto queda
  creado y la pantalla de edición avisa qué falta cargar.
- **#8 Gestión de fotos:** nuevo `PUT /products/:id/images` con la lista
  final en orden (la primera es la principal). Solo acepta URLs que el
  producto ya tiene. En la edición: borrar (con confirmación), mover y
  "hacer principal". Los archivos borrados quedan en S3 sin referencia.

---

## [0.37.2] - 2026-11-19

### Fix: buscador, importadores y fotos recortadas (bugs #1, #3, #4, #7 y #9 de QA del 18/11)

- **#1 Buscador de productos (backoffice):** usaba `Like`, que distingue
  mayúsculas ("yeso" no encontraba "Yeso", "yes1" no encontraba "YES1").
  Ahora `ILike` + trim, sobre nombre y SKU.
- **#3 Importar productos:** nuevos alias de encabezado en español
  (`Producto`, `Precio Lista`, `Precio de lista`, `Precio final`, `Cod`,
  `Artículo`, etc.). El parser ahora detecta CSV separados por `;` (lo que
  exporta Excel en español, donde la coma es decimal) y tolera BOM. Botón
  "Plantilla" con un CSV de ejemplo, y aviso de error si el archivo no se
  puede leer (antes fallaba en silencio).
- **#4 / #9 Importar stock:** acepta la columna **SKU** (antes exigía el ID
  interno `product_id`, que se sigue aceptando). Muestra el resultado en
  pantalla (actualizados + errores por fila) y tiene su propia plantilla
  (`SKU;Cantidad`). Cantidad `0` ya no se toma como "falta la columna".
- **Seguridad (encontrado de paso):** `StockService.updateStock` creaba la
  fila de stock sin validar que el producto fuera de la empresa cuando no
  existía stock previo. Ahora valida en ese caso; el import por
  `product_id` también.
- **#7 Fotos recortadas:** las tarjetas de producto (tienda pública y
  backoffice) usan `object-contain` en vez de `object-cover`, así las fotos
  verticales se ven completas.

---

## [0.37.1] - 2026-11-19

### Fix: stock en 0 al vender y pantalla de Pedidos vacía (bugs #13 y #14 de QA del 18/11)

- **#13 — al aceptar un pedido el stock quedaba en 0.** `OrdersService.updateStatus()`
  llamaba a `StockService.updateStock({ quantity: 0 })` al pasar a Aceptado,
  que pisa el stock total con 0 en vez de descontar. Nuevo
  `StockService.applyOrderMovement()` que usa el campo `reserved_quantity` (ya
  existía, nunca se usaba) y corre dentro de la misma transacción del cambio
  de estado:
  - Aceptado → reserva (`reserved_quantity += qty`, movimiento `reserva`).
    Total no cambia, Disponible baja.
  - Despachado → descuenta (`quantity -= qty`, libera la reserva, movimiento
    `salida`).
  - Cancelado después de Aceptado → libera la reserva (movimiento
    `liberacion`). Antes estaba sin implementar.
  - Cada movimiento queda en el historial con `order_id`. Nunca deja valores
    negativos (pedidos aceptados con el código viejo no tienen reserva).
  - Tests nuevos en `stock/tests/stock.service.spec.ts` y en
    `orders.service.spec.ts`.
  - **Dato a corregir a mano:** YES1 y PB1 de Certezza quedaron en 0 por el
    bug; hay que cargarles el stock real desde Stock.
- **#14 — Pedidos y Dashboard sin aviso de error.** Si la API falla, ahora se
  muestra un aviso con botón Reintentar en vez de una tabla vacía o $0. La
  tabla de pedidos también muestra un estado vacío explícito. Causa probable
  del 500 en `/orders`: el código del tracking con Google Maps (columnas
  `route_*`, 0.37.0) quedó corriendo antes de que se ejecutara la migración
  `AddRouteToOrders` tras la caída del mediodía del 18/11 (la que corrigió
  `forwardRef` en 60e5888). El deploy automático de las 19:14 ya corrió las
  migraciones; queda por confirmar en producción.

---

## [0.37.0] - 2026-11-18

### Feature: tracking con Google Maps embebido in-app (backend, ver ADR-027)

Spec completo en `docs/specs/fase4e-tracking-google-maps.md`. Reemplaza el
enfoque anterior (Leaflet/OSM + deep link externo a Google Maps, ver
ADR-022) por Google Maps embebido en los 3 surfaces (comercio, delivery,
comprador) y ruta calculada server-side via Directions API. Esta entrega
es solo el backend; frontend/mobile quedan para una siguiente etapa.

- `GoogleMapsService` nuevo (`logistics/google-maps.service.ts`): wrapper
  best-effort sobre la Directions API (mismo patrón que `AfipService` /
  `PaymentsService` — sin `GOOGLE_MAPS_SERVER_API_KEY` configurada, queda
  deshabilitado y no bloquea nada).
- `OrdersService.updateStatus()`: al pasar un pedido a `Despachado`, calcula
  la ruta UNA sola vez (compañía → `deliveryAddress`) y la guarda en el
  pedido (`route_polyline`, `route_distance_meters`,
  `route_duration_seconds`, `route_calculated_at` — migración
  `1790790000000-AddRouteToOrders`). Si falla, el despacho sigue igual.
- Nueva tabla `delivery_locations` (migración
  `1790780000000-CreateDeliveryLocations`) + entidad `DeliveryLocation`:
  extiende el tracking de ubicación (ADR-018) para cubrir también al
  delivery independiente (ADR-026), que no tenía tabla propia. Nuevo
  endpoint `PUT /delivery-orders/location`.
- `LogisticsService.getActiveDriverLocations()` ahora mezcla resultados de
  repartidor interno (`driver_locations`) y delivery independiente
  (`delivery_locations`) en una sola respuesta.
- Nuevo endpoint `GET /buyer-orders/:id/tracking`: posición en tiempo real
  del repartidor asignado + ruta, para el comprador (fuera de alcance en
  ADR-018). Devuelve 404 si el pedido no está Despachado, sin repartidor
  asignado, o sin posición reportada todavía.
- `.env.example`: nuevas variables `GOOGLE_MAPS_API_KEY` (pública,
  frontend) y `GOOGLE_MAPS_SERVER_API_KEY` (privada, backend).
- Requiere activar facturación en Google Cloud por primera vez (sin costo
  esperado a la escala actual — ver sección "Costo de Google Maps" del
  spec).

## [0.36.1] - 2026-11-18

### Fix: bug urgente de login tras el registro ("contraseña inválida" con email bien tipeado)

Reporte real de un cliente: se registró, y al intentar volver a entrar la
app le decía credenciales inválidas, aunque la contraseña era correcta.

- **Causa raíz**: ninguna de las 3 identidades (`CompanyUser`, `Buyer`,
  `Delivery`) normalizaba el email (trim + lowercase) al registrar ni al
  loguear. Si el email se guardaba con una capitalización y se tipeaba el
  login con otra (muy común: autocapitalización del teclado, copy/paste),
  el `findOne` por email no encontraba la fila. Como el mensaje de error es
  genérico (`Credenciales inválidas`, igual para "no existe" y para
  "contraseña incorrecta"), el síntoma se percibía como contraseña
  inválida.
- Nuevo helper `normalizeEmail()` (`common/utils/normalize-email.ts`),
  aplicado en registro, login y búsquedas por email en
  `UsersService` (empresa + invitaciones), `BuyersService` y
  `DeliveriesService`.
- Migración `1790770000000-NormalizeExistingEmails`: corrige los emails ya
  guardados en `companies`, `company_users`, `buyers` y `deliveries` (el
  fix de código solo evita casos nuevos, no arregla las filas ya mal
  guardadas como la del cliente que reportó el problema).
- Tests nuevos: normalización en `users.service.spec.ts`, y specs nuevos
  `buyers.service.spec.ts` / `deliveries.service.spec.ts` (no existían).

### Fix: CI roto en 3 checks (backend, frontend, mobile)

- `afip.service.spec.ts` esperaba que el `CbteTipo` de la factura dependiera
  de `company.ivaCondition` (condición de IVA del fabricante), pero la
  corrección de ADR-010 en `bc75bbd` cambió la lógica para que dependa de
  `AFIP_ISSUER_IVA_CONDITION` (la condición de IVA del CUIT que
  efectivamente emite, configurado a nivel plataforma). El test quedó
  desactualizado y nunca se corrigió. Se actualizó el test para reflejar el
  comportamiento correcto y documentado.
- `frontend` y `mobile` fallaban con `Cannot find module '@obraya/shared'`:
  el workflow de CI nunca compilaba `packages/shared` antes de esos jobs
  (su `dist/` está en `.gitignore`, no viene en el checkout). Se agregó
  `npm run build --workspace=packages/shared` como paso previo en ambos
  jobs, y se agregó el build real al job `shared` (antes solo corría lint).

## [0.36.0] - 2026-11-18

### Feat: separación de la comisión de ObraYa (4%) y el fee de Mercado Pago en cada pedido

Pedido explícito: "ObraYa recibe el 4% del total de la venta, hay que
separar lo que cobra Mercado Pago". Hasta ahora `Order` no registraba
ningún desglose: `totalAmount` se cobraba íntegro al comprador sin que
quedara trazado cuánto correspondía a ObraYa, cuánto a MercadoPago y
cuánto neto le quedaba al fabricante.

- `Company.platformCommissionPercent` (int, default 4) — mismo patrón que
  `driverCommissionPercent` (ADR-017), permite negociar % distinto por
  empresa a futuro aunque hoy sea un 4% plano a nivel plataforma.
- Nuevas columnas en `Order`: `platformCommissionAmount` (centavos,
  calculado al crear el pedido sobre `itemsTotal` — **sin** el envío, que
  es un costo logístico que pasa íntegro al fabricante/flota, no "venta"),
  `mpFeeAmount` (centavos, null hasta que el webhook confirma el pago;
  `0` en Efectivo/Transferencia) y `netAmountToCompany` (centavos,
  `totalAmount - platformCommissionAmount - mpFeeAmount`).
- `OrdersService.create()`: calcula `platformCommissionAmount` con el %
  vigente de la empresa en ese momento (no se recalcula si cambia después).
  Para Efectivo/Transferencia calcula `netAmountToCompany` de una, porque
  no hay fee de MP que esperar.
- `PaymentsController.webhook`: cuando MP confirma `approved`, suma los
  `fee_details` del Payment (vienen en ARS, se convierten a centavos) y
  completa `mpFeeAmount`/`netAmountToCompany`.
- Migración `1790760000000-AddPlatformCommissionToOrders`.
- El desglose financiero (comisión propia, fee de MP, neto de la empresa)
  es información interna de ObraYa/el fabricante: se oculta en las
  respuestas de `/buyer-orders` y `/delivery-orders` (comprador y delivery
  independiente no tienen por qué ver cuánto se queda cada parte),
  manteniéndose visible solo en el backoffice del fabricante.
- Tests nuevos en `orders.service.spec.ts` cubriendo el cálculo con % default
  y % negociado, Efectivo/Transferencia vs MercadoPago, y que el envío no
  entra en la base de cálculo de la comisión.
- Pendiente a futuro (no bloqueante para este cambio): hoy todos los pagos
  de MercadoPago entran a la cuenta de ObraYa (no hay split-payment real
  por vendedor vía OAuth); el reparto comisión/neto es contable/informativo,
  todavía no dispara una transferencia real al fabricante.

---

## [0.35.0] - 2026-11-18

### Fix: import de productos por CSV/Excel estaba roto (bug de seguridad global) + carga de precio/stock en el mismo archivo

El import masivo de productos (CSV) y de stock (CSV) no funcionaba para
nadie, ni con CSV ni con Excel. La causa real no era la falta de soporte
de XLSX (aunque tampoco existía): el `SecureValidationPipe` global (ver
ADR-007) sanitiza cualquier parámetro de los controllers, incluido
`@UploadedFile()`, y `InputSanitizerService.sanitizeObject()` reconstruía
cualquier `object` iterando `Object.entries()` — para un `Buffer` (que es
`typeof 'object'`), eso devuelve sus bytes como claves `"0","1","2"...` y
el objeto resultante pierde el prototipo de `Buffer`. El archivo subido
llegaba corrupto a cualquier parser (CSV o Excel), rompiendo el import
desde el día uno. Fix: `sanitizeObject` ahora hace `Buffer.isBuffer(obj)`
y lo devuelve intacto antes de la rama de objeto genérico
(`input-sanitizer.service.ts`).

- Nuevo `common/utils/spreadsheet-parser.ts`: parser único para CSV y
  Excel (.xlsx/.xls), usado tanto por el import de productos como por el
  bulk-update de stock. Se usa `exceljs` (no `xlsx`/SheetJS, que tiene
  vulnerabilidades altas sin parche de prototype pollution y ReDoS,
  inaceptable para archivos subidos por usuarios externos).
- `ProductsService.importFromFile` (antes `importFromCsv`, solo CSV):
  ahora admite también columnas opcionales `price` (ARS, acepta `1234.56`
  o `1234,56`) y `stock`/`quantity` en el mismo archivo, seteando el
  precio B2C (`PricesService.setPrice`) y el stock inicial
  (`StockService.updateStock`) de una sola pasada — pedido explícito:
  "los comercios deben poder hacer la carga de todo su stock" en un solo
  archivo, no solo los datos del producto.
- `StockService.bulkUpdateFromCsv` migrado al mismo parser (ahora admite
  Excel, no solo CSV).
- Frontend: nuevo botón "Importar CSV/Excel" en `/products` (antes no
  existía ningún control de import en esa página, pese a que el texto del
  estado vacío lo mencionaba) con feedback de creados/actualizados/errores
  por fila. El input de `/stock` ahora también acepta `.xlsx`/`.xls`
  (antes `accept=".csv"` lo bloqueaba en el selector de archivos).
- Verificado en local contra Postgres real: CSV y Excel, alta y
  actualización por SKU, parseo de precio con coma decimal, y que el fix
  del sanitizer no rompe ningún otro test (`npx jest` — 127/128 ok, la
  única falla es preexistente en `afip.service.spec.ts`, no relacionada).

---

## [0.34.0] - 2026-11-17

### Nueva identidad "Delivery" independiente + selector de registro de 3 vías en la landing

Hasta ahora el repartidor (`Driver`, ver ADR-019) era un perfil 1:1 de un
`CompanyUser` con rol `Logistica`, de alta por invitación de la empresa —
sin login propio ni auto-registro público. El negocio pidió explícitamente
que cualquier persona pueda darse de alta como repartidor independiente,
cargando sus datos y tipo de vehículo, y ver los pedidos disponibles de
todo el marketplace (no solo de una empresa). Esto entra en conflicto
directo con ADR-019, así que se documentó como una identidad nueva que
**coexiste** con `Driver` en vez de reemplazarlo — ver **ADR-026**.

- Backend: nueva entidad `Delivery` (tabla `deliveries`), con JWT propio
  (`'jwt-delivery'`) y auto-registro público, siguiendo el mismo patrón que
  `Buyer` (ADR-006): `DeliveriesService`, `DeliveryAuthService`,
  `DeliveryAuthController` (`/delivery-auth/register|login|refresh`),
  `DeliveryJwtStrategy`/`DeliveryJwtAuthGuard`.
- `Order` ganó columnas nullable `assignedDeliveryId`/`assignedDeliveryAt`
  (migración `AddAssignedDeliveryToOrders`), mutuamente excluyentes con
  `assignedDriverId` vía `UPDATE ... WHERE assigned_driver_id IS NULL AND
  assigned_delivery_id IS NULL` (mismo patrón atómico que ya usaba
  `claimOrder`, ahora replicado en `claimOrderForDelivery`). Nuevo
  `DeliveryOrdersController` (`/delivery-orders/available|mine|:id/claim|
  :id/unassign|:id/delivered`), sin tocar ningún endpoint ni guard
  existente de `OrdersController`/`BuyerOrdersController`.
- Frontend: `/get-started` — selector público de los 3 tipos de registro
  (Comercio → `/register`, Delivery → `/delivery/register`, Comprador →
  `/account/register`), enlazado desde un nuevo botón "Registrate" en el
  header de la landing (`UnicornLanding.tsx`). Nuevas páginas
  `/delivery/register`, `/delivery/login` y `/delivery/orders` (pestañas
  "Disponibles"/"Mis pedidos", reclamar y marcar entregado), con
  `lib/delivery-auth.ts` (sesión en localStorage, claves separadas de
  `buyerUser`/`user` para poder tener las tres sesiones abiertas a la vez).
- Migraciones `CreateDeliveries` y `AddAssignedDeliveryToOrders`
  verificadas (up + down) contra una base Postgres limpia, y corridas
  luego contra la base de producción. Build + deploy de backend y
  frontend a producción (EC2 vía ECR), verificado en vivo
  (`/delivery-auth/*`, `/delivery-orders/*`, `/get-started`,
  `/delivery/register`, `/delivery/login`, `/delivery/orders`).

---

## [0.33.10] - 2026-11-17

### Límite de intentos de login subido de 5 a 15 (misma ventana de 15min)

Tras el fix de 0.33.9 (`trust proxy`), el rate limit de login ya aisla
correctamente por IP real — pero la clave del throttler es IP+endpoint, no
IP+cuenta: probar el login de varias cuentas distintas (SuperAdmin +
cliente) seguidas desde la misma red agotaba igual el cupo de 5, generando
fricción real durante soporte/testing en vivo (síntoma reportado como
"sigue el mismo error" tras el fix de IP). Se sube `limit` de 5 a 15 en
ambos lugares que lo definen: `throttling.module.ts` (default del módulo)
y los `@Throttle(...)` a nivel de clase en `auth.controller.ts` y
`buyer-auth.controller.ts` (que tienen precedencia sobre el módulo vía
`Reflector.getAllAndOverride`, asi que había que tocar los tres o el
cambio no tenía efecto). Ventana sin cambios (15 min). Se reinició el
contenedor de producción para limpiar los contadores en memoria mientras
se desplegaba el fix.

---

## [0.33.9] - 2026-11-17

### Bug crítico: rate limit de login bloqueaba a TODOS los usuarios, no por IP

El SuperAdmin y un cliente (Certezza) reportaron `ThrottlerException: Too
Many Requests` al intentar loguearse, sin haber hecho ellos 5 intentos
cada uno. Causa: el backend corre detrás de Caddy (reverse proxy) pero
Express nunca fue configurado con `trust proxy` — sin eso, ignora
`X-Forwarded-For` y `req.ip` es igual para **todas** las requests (la IP
interna de Caddy). El throttler de login (5 intentos/15min "por IP", ver
`throttling.module.ts`) terminaba siendo 5 intentos/15min **para todo el
sitio junto**: cualquier combinación de intentos fallidos de cualquier
usuario (incluyendo los intentos fallidos de Certezza por el typo de
0.33.8) agotaba el límite y bloqueaba el login de todos los demás.

Fix: `app.set('trust proxy', 1)` en `main.ts` (el backend solo es
alcanzable a través de Caddy, un único hop, nunca se publica el puerto
3000 al host — confiar en ese hop es seguro). Desplegado a producción;
el restart del contenedor también reseteó los contadores en memoria del
throttler, desbloqueando a todos de inmediato. Verificado con login real
del SuperAdmin contra `api.obraya.com.ar` → `200 OK`.

---

## [0.33.8] - 2026-11-17

### Bug real en producción: fabricante registrado sin email y sin poder ingresar

Un fabricante real (Certezza s.r.l.) se registró y reportó no haber
recibido el email de confirmación y no poder ingresar a cargar su
catálogo. Investigación y fix (ver ADR-025):

- **`EmailService` nunca enviaba nada en producción**: exigía
  `AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY` explícitas que nunca
  estuvieron seteadas en la instancia (ni hacía falta: el IAM role ya
  tiene `ses:SendEmail`). Se refactorizó para usar el provider chain
  default del SDK (mismo patrón que `StorageService`/S3) — ya no requiere
  esas dos variables.
- Se agregó email de "registro recibido" al fabricante y alerta a ObraYa
  (`ADMIN_NOTIFICATION_EMAIL`) cuando se registra una empresa nueva, y
  email de "empresa aprobada" cuando `AdminService` pasa el status a
  `active`. Antes no existía ningún email en este flujo.
- Causa puntual del login: el admin de Certezza se registró con un typo
  en su email (`...gmail.coom`) — se corrigió en la base de producción y
  se aprobó manualmente la empresa para desbloquearlo. El login y la
  carga de productos nunca bloquearon por `Company.status` (se revisó
  código, no hay guard ahí) — el síntoma era 100% el email mal escrito.
- Verificado en producción: `[EmailService] AWS SES inicializado` en el
  log de arranque, y un envío de prueba vía `aws ses send-email` desde la
  instancia (mismo IAM role que usa la app) entregó correctamente.

---

## [0.33.7] - 2026-11-17

### Decisiones Tomadas

- **Dominio separado para la landing de marketing** (ver ADR-024).
  `obraya.com.ar` (apex) ahora sirve la landing (`UnicornLanding`), y
  `app.obraya.com.ar` volvió a mostrar siempre la app de compra en `/`
  (se eliminó el split responsive `hidden md:block`/`md:hidden`
  introducido en 0.33.6). Mismo contenedor de frontend para ambos
  dominios: `middleware.ts` hace `rewrite` de `/` a `/landing` según el
  header `Host`. Los links de la landing a la app ahora son absolutos a
  `https://app.obraya.com.ar`.
- Nuevo registro DNS `aws_route53_record.apex` (`infra/terraform/route53.tf`)
  y bloque nuevo en `infra/docker/Caddyfile` para `obraya.com.ar` (mismo
  Elastic IP, Caddy emite su propio certificado Let's Encrypt).
  Desplegado y verificado: `https://obraya.com.ar` → `200` (landing),
  `https://app.obraya.com.ar` → `200` (app, sin landing).

---

## [0.33.6] - 2026-11-17

### Decisiones Tomadas

- **Landing de marketing para desktop/web.** Nuevo componente
  `packages/frontend/src/components/landing/UnicornLanding.tsx`, mostrado
  en `/` solo en viewport `md` o mayor (`hidden md:block`); mobile sigue
  yendo directo a la experiencia de app actual (`md:hidden`), sin cambios.
  Pensada para convertir visitas de marketing (buscadores, redes, campañas)
  en vez de llevar directo al catálogo. Usa los assets de marca nuevos en
  `brand/` y `packages/frontend/public/brand/obraya-lockup.svg`.
- Desplegada a producción (`https://app.obraya.com.ar`, verificado `200 OK`
  en viewport desktop).

### Corregido

- El `matcher` del middleware (`packages/frontend/src/middleware.ts`)
  interceptaba cualquier archivo estático servido desde `/public` o las
  convenciones de metadata de Next (favicon.ico, icon.png, apple-icon.png,
  SVGs de `/brand`) y los redirigía a `/login` por no tener token. Corregido
  excluyendo del matcher cualquier ruta con extensión de archivo.

---

## [0.33.5] - 2026-11-17

### Decisiones Tomadas

- **Términos y Condiciones + Política de Privacidad publicados** (ver
  `docs/backlog-salida-produccion.md` punto 11, único bloqueante legal que
  faltaba para operar con pagos y datos personales en Argentina). Nuevas
  paginas `packages/frontend/src/app/terminos/page.tsx` y
  `.../privacidad/page.tsx`, agregadas a `PUBLIC_PREFIXES` en
  `packages/frontend/src/middleware.ts` para que sean accesibles sin login,
  y linkeadas desde el footer del home (`packages/frontend/src/app/page.tsx`).
  Contenido cubre: rol de ObraYa como intermediario (no vendedor), pagos vía
  Mercado Pago, facturación electrónica AFIP/ARCA, Ley de Defensa del
  Consumidor (24.240) y Ley de Protección de Datos Personales (25.326).
  Desplegado a producción (`https://app.obraya.com.ar/terminos` y
  `/privacidad`, verificado `200 OK`).

### Riesgos / Pendientes

- Es un borrador inicial, no redactado por un abogado — el propio texto de
  las páginas lo advierte. Debe revisarse con un profesional matriculado en
  Argentina antes de considerarse definitivo, en especial las cláusulas de
  responsabilidad del marketplace y el alcance de los derechos ARCO sobre
  datos personales.

---

## [0.33.4] - 2026-11-17

### Decisiones Tomadas

- **SES sale de modo sandbox.** Nuevo `infra/terraform/ses.tf`: identidad
  de dominio `obraya.com.ar` con Easy DKIM (3 CNAME) + dominio MAIL FROM
  propio (`mail.obraya.com.ar`, MX + SPF) para mejorar reputación de
  entrega. Solicitud de salida de sandbox enviada vía
  `aws sesv2 put-account-details` (mail type transactional) y **aprobada
  automáticamente** (`ReviewDetails.Status: GRANTED`) — cuota ahora
  50.000 emails/día. Las invitaciones a usuarios y notificaciones por
  email ya le llegan a destinatarios reales, no solo a direcciones
  verificadas manualmente.
- **Alarma de presupuesto AWS.** Nuevo `infra/terraform/budget.tf`:
  `aws_budgets_budget` mensual (default USD 50), notifica por email a
  80% de gasto real, 100% proyectado y 100% real.
- **Backups de Postgres.** Nuevo `infra/terraform/backups.tf`: bucket S3
  dedicado `obraya-backups-production` (privado, cifrado, lifecycle de
  30 días). Script `/opt/obraya/backup-db.sh` (`pg_dump` + gzip + subida a
  S3) instalado en la instancia y agendado por cron diario a las 6am UTC
  (3am Argentina). Permisos agregados al role de la instancia
  (`infra/terraform/iam.tf`).

### Riesgos

- El script de backup y el cron se instalaron manualmente en la
  instancia EC2 (mismo patrón ya usado para `docker-compose.prod.yml`/
  `Caddyfile`, ver README.md) — no están en `user_data` de Terraform. Si
  la instancia se recrea, hay que reinstalar `/opt/obraya/backup-db.sh` y
  el cron a mano.

---

## [0.33.0] - 2026-11-17

### Decisiones Tomadas

- **Primer deploy real a producción.** `terraform apply` corrido contra
  una cuenta de AWS real (`sa-east-1`, ver ADR-020): instancia EC2 +
  Docker Compose + Caddy levantados, DNS apuntando, HTTPS funcionando en
  `api.`/`admin.`/`app.obraya.com.ar`. Secrets de JWT/DB/Mercado
  Pago/Firebase/Sentry cargados en Secrets Manager. Migración inicial de
  TypeORM corrida sin errores contra la base real.

### Corregido

- `packages/shared` nunca se compilaba a JavaScript antes de este deploy
  (`package.json` apuntaba a `src/index.ts` en vez de `dist/`, y no tenía
  `tsconfig.json` propio) — rompía cualquier build de producción del
  backend/frontend. Agregado `packages/shared/tsconfig.json`, corregidos
  `main`/`types` en `package.json`, y agregado el paso de build del
  package `shared` en `infra/docker/Dockerfile.backend` y
  `Dockerfile.frontend`.
- `packages/backend/src/database/database.module.ts` forzaba SSL en la
  conexión a Postgres cuando `NODE_ENV=production`, asumiendo el diseño
  original de RDS (ADR-015) — pero ADR-020 corre Postgres local sin SSL,
  causando `Error: The server does not support SSL connections` en
  producción. Ahora `ssl` depende de una env var explícita
  `DATABASE_SSL` (`packages/backend/src/config/app.config.ts`), no de
  `NODE_ENV`.

### Documentación

- `docs/checklist-deploy-produccion.md`: sección 6/7 actualizadas,
  infraestructura de deploy marcada como resuelta.
- Nuevo `docs/backlog-salida-produccion.md`: backlog de lo que falta para
  operar en serio (no para "llegar a producción", que ya está hecho) —
  AFIP real, confirmar token de Mercado Pago de producción, salir del
  sandbox de SES, backups de Postgres, alarma de presupuesto, automatizar
  CI/CD, y pendientes de negocio (soporte, términos y condiciones).

### Verificado

- `curl https://api.obraya.com.ar/api/v1/health` → `200` (DB `ok: true`).
- `curl https://admin.obraya.com.ar` y `https://app.obraya.com.ar` → `200`.
- Migración (`migration:run`): 5 migraciones ejecutadas sin errores.

---

## [0.33.1] - 2026-11-17

### Corregido

- `AfipService` (`packages/backend/src/modules/afip/afip.service.ts`)
  quedaba deshabilitado en producción con error `401` al emitir
  facturas, detectado al probar un pedido real de punta a punta con el
  certificado/CUIT reales recién configurados. Causa: la librería
  `@afipsdk/afip.js` no habla directo con los servidores de AFIP — todas
  sus llamadas (incluso con certificado propio) pasan por un proxy en la
  nube de AfipSDK (`app.afipsdk.com`), que exige su propio
  `access_token` (gratuito, se obtiene registrándose en esa plataforma)
  y nunca estaba configurado. Agregada la variable `AFIP_ACCESS_TOKEN`
  (`.env.example`, ver ADR-010); en producción el módulo ahora exige
  esta variable igual que `AFIP_CERT_PATH`/`AFIP_KEY_PATH`, en vez de
  fallar en silencio con un 401 al primer intento de facturación.

### Verificado

- Flujo de pedido de punta a punta contra producción real (`curl`):
  registro de empresa → aprobación (vía usuario `SuperAdmin` creado con
  `seed:test-users`) → alta de producto/precio/stock → registro de
  comprador → creación de pedido → `Nuevo → Aceptado → Preparación →
  Despachado`. Todo el flujo de negocio funcionó sin errores; solo la
  emisión de la factura AFIP falló por el motivo de arriba (pendiente
  reintentar una vez cargado `AFIP_ACCESS_TOKEN` en producción).

---

## [0.33.2] - 2026-11-17

### Corregido

- `AfipService.createInvoice` elegía el tipo de comprobante (Factura B
  vs C) según `company.ivaCondition` del **fabricante** dueño del
  pedido — incorrecto, ya que quien efectivamente factura ante AFIP es
  **ObraYa**, con un único CUIT compartido para todos los fabricantes
  (ver ADR-010, sección "Consecuencias"). Detectado al reintentar el
  pedido de punta a punta tras cargar `AFIP_ACCESS_TOKEN`: AFIP rechazó
  la Factura B con el error real `(10000) NO AUTORIZADO A EMITIR
  COMPROBANTES - LA CUIT INFORMADA NO CORRESPONDE A UN RESPONSABLE
  INSCRITO EN EL IMPUESTO IVA`, porque el CUIT compartido configurado es
  Monotributo. Agregada la variable `AFIP_ISSUER_IVA_CONDITION`
  (`.env.example`, default `MONOTRIBUTO`): ahora el tipo de comprobante
  depende de la condición de IVA de quien emite (`AFIP_CUIT`), no del
  fabricante. Ver corrección documentada en ADR-010.

### Verificado

- Pedido de punta a punta (`OBY-MWL4X4KD-MY2`) llevado a `Despachado`
  contra producción real: AFIP devolvió CAE real `86463187159134`,
  Factura C N°68, `afipStatus: "emitida"`. Flujo de negocio completo
  (registro de empresa → aprobación → alta de producto → compra →
  despacho → facturación AFIP) confirmado funcionando de punta a punta
  en producción.

---

## [0.33.3] - 2026-11-17

### Corregido

- El secret `obraya/production/mercadopago-access-token` en Secrets
  Manager tenía el placeholder `CHANGEME`... en realidad tenía el texto
  "PEGÁ_ACÁ_TU_ACCESS_TOKEN_DE_PRODUCCION" pegado **antes** del token
  real en vez de haber sido reemplazado (`put-secret-value` concatenó en
  vez de sobrescribir), dejando un valor corrupto que habría roto
  cualquier intento de cobro real. Corregido con el valor limpio
  (`APP_USR-...`) y redeploy del backend.

### Verificado

- Token de Mercado Pago validado contra `GET
  https://api.mercadopago.com/users/me`: es un token de **producción**
  real (prefijo `APP_USR-`, no `TEST-`), asociado a la cuenta real de
  Mercado Pago de Delyana (`DELYVELAZCO`, delyanave@gmail.com).

---

## [0.32.0] - 2026-11-16

### Decisiones Tomadas

- **ADR-023**: corrige un bug de rate limiting detectado durante la
  verificación manual de Fase 4d: el throttler `auth` (5 intentos/15min,
  pensado solo para login) se estaba aplicando a toda la API (`/orders`,
  `/delivery`, etc.) por el comportamiento por defecto de
  `@nestjs/throttler` (todos los throttlers nombrados aplican a todas las
  rutas salvo `@SkipThrottle` explícito). Bug latente desde ADR-007, nunca
  disparado antes por falta de tráfico sostenido en pruebas.

### Agregado

- `packages/backend/src/config/scoped-throttler.guard.ts`:
  `ApiThrottlerGuard`/`AuthThrottlerGuard`, cada uno filtra
  `this.throttlers` a un único throttler nombrado en `onModuleInit()`.
- ADR-023 (`docs/adrs/ADR-023-alcance-correcto-rate-limiting-por-throttler.md`).

### Modificado

- `packages/backend/src/config/throttling.module.ts`: elimina los
  throttlers `general` y `search` (redundante/nunca usado); `api` sube de
  50/min a 120/min y pasa a ser el único `APP_GUARD` global
  (`ApiThrottlerGuard`); `auth` (5/15min, sin cambios) se aplica solo vía
  `AuthThrottlerGuard` exportado; módulo pasa a `@Global()`.
- `packages/backend/src/modules/users/auth.controller.ts` y
  `packages/backend/src/modules/buyers/buyer-auth.controller.ts`: agregan
  `@UseGuards(AuthThrottlerGuard)` junto al `@Throttle({ auth: {...} })`
  existente.

### Verificado

- `npm run build --workspace=packages/backend`: build limpio.
- 6 intentos seguidos de `POST /auth/login` con credenciales inválidas:
  los primeros 5 devuelven `401`, el 6° devuelve `429` (el throttler
  `auth` sigue protegiendo login correctamente).
- 8 requests seguidos a `GET /health`: los 8 devuelven `200` (rutas
  fuera de login ya no heredan el límite de `auth`).

---

## [0.31.0] - 2026-11-16

### Decisiones Tomadas

- **Fase 4d: ruteo optimizado para repartidores** (ver
  `docs/specs/fase4d-ruteo-optimizado.md` y ADR-022). Se descarta integrar
  la Directions/Geocoding API de pago de Google (Opción A): se delega el
  ruteo a la app de Google Maps del repartidor via deep link (Opción B),
  sin costo ni facturación de Google Cloud — mismo criterio que
  ADR-008/012/018.
- Se relaja la restricción de "un solo pedido activo a la vez" en
  `/delivery` (introducida en Fase 4c): sin eso, el botón de ruteo con 2+
  paradas no tenía ningún caso de uso real. Un repartidor ahora puede
  tomar varios pedidos `Despachado` asignados simultáneamente.

### Agregado

- Botón "Abrir ruta en Google Maps" en `/delivery`, visible con 2 o más
  pedidos asignados: arma la URL `google.com/maps/dir` con las
  direcciones de los pedidos como `waypoints`/`destination` y, si hay
  permiso de geolocalización, la posición actual como `origin`.
- Tarjeta simple (`AssignedOrderCard`) para los pedidos asignados más allá
  del primero, con botón directo "Marcar entregado" (el primer pedido
  conserva el timeline paso a paso existente).
- ADR-022 (`docs/adrs/ADR-022-ruteo-repartidores-google-maps-deeplink.md`).

### Modificado

- `packages/frontend/src/app/(backoffice)/delivery/page.tsx`: "Pedidos
  disponibles" ya no se oculta mientras hay una entrega activa; el reporte
  de posición (ADR-018) ahora depende de tener al menos un pedido
  asignado, no solo del primero.
- `docs/specs/fase4d-ruteo-optimizado.md`: estado actualizado a
  Implementado.
- `docs/roadmap-estado-actual.md`: sección Fase 4 actualizada con el
  párrafo de Fase 4d.

### Verificado

- `npm run build --workspace=packages/frontend`: build limpio.
- No hay cambios de backend ni de modelo de datos (confirmado en el spec:
  la URL de Google Maps se arma enteramente en el frontend con datos que
  `GET /orders?assignedToMe=true` ya devuelve).

---

## [0.30.0] - 2026-10-31

### Decisiones Tomadas

- **ADR-021**: banners publicitarios pagos en el home, distintos del
  carrusel de promos de ADR-009 (ese deriva de descuentos reales
  `Price.scheduledDiscount`; este es contenido pago que el equipo ObraYa da
  de alta manualmente). Click siempre navega a la ficha del comercio dentro
  de la app, nunca a una URL externa.

### Agregado

- Entidad `SponsoredBanner` (`companyId`, `title`, `subtitle`, `imageUrl`,
  `ctaLabel`, `startDate`, `endDate`, `priority`, `isActive`) + migración
  `CreateSponsoredBanners`.
- `MarketplacePublicService.findActiveSponsoredBanners()` y endpoint
  público `GET /public/sponsored-banners`.
- CRUD en `/admin/sponsored-banners` (alta/edición/baja manual por el
  equipo ObraYa).
- Tipo compartido `SponsoredBanner` en `packages/shared`.
- Banner publicitario rotativo (cada 5s si hay más de uno activo) en el
  home: en la web (`app/page.tsx`), entre el subtítulo del hero y el
  buscador; en mobile (`app/(tabs)/index.tsx`), debajo del header con
  buscador.
- Datos de ejemplo en `seed-mock-data.ts`: 3 banners (Corralón Norte,
  Ferretería Central, Distribuidora Norte) y la empresa "Corralón Norte".
- `docs/adrs/ADR-021-banners-publicitarios-pagos.md`.

## [0.29.0] - 2026-10-25

### Decisiones Tomadas

- **ADR-020**: se revisa ADR-015 para la etapa pre-lanzamiento. Reemplaza
  ECS Fargate + RDS + ElastiCache + ALB por **una sola instancia EC2**
  (`t4g.small`) corriendo Postgres/Redis/backend/frontend como contenedores
  de Docker Compose, con Caddy de reverse proxy + HTTPS automatico via
  Let's Encrypt — baja el costo estimado de ~110-120 USD/mes a ~20-25
  USD/mes. Motivo: cero trafico real todavia, pagar por alta disponibilidad
  sin nada que escalar es sobrecosto. ADR-015 queda como diseno de destino
  para cuando el volumen lo justifique (marcado "Superseded" mientras
  tanto, no se borra).
- Se evaluo salir de AWS por completo (Hetzner/Fly.io/Railway) para bajar
  costo aun mas; se descarto por falta de region en Sudamerica y porque
  StorageService/SES ya estan integrados especificamente contra APIs de
  AWS (reescribirlos saldria mas caro que el ahorro).

### Agregado

- `infra/terraform/ec2.tf`: instancia EC2 (AMI Amazon Linux 2023 arm64 via
  SSM Parameter Store, sin hardcodear AMI ID) + Elastic IP asociada +
  `user_data` que instala Docker/Compose.
- `infra/docker/docker-compose.prod.yml`: Postgres/Redis/backend/frontend/
  Caddy en la instancia unica, imagenes de backend/frontend desde ECR (no
  se buildean en la instancia).
- `infra/docker/Caddyfile`: reverse proxy + HTTPS automatico (Let's
  Encrypt HTTP-01) para `app./admin./api.obraya.com.ar`.
- `docs/adrs/ADR-020-infraestructura-ec2-single-instance.md`.

### Eliminado

- `infra/terraform/ecs.tf`, `alb.tf`, `rds.tf`, `elasticache.tf`,
  `cloudwatch.tf` — reemplazados por `ec2.tf` + docker-compose.prod.yml.
  Postgres/Redis dejan de ser servicios managed (RDS/ElastiCache) y vuelven
  a ser contenedores, igual que en dev, pero en la instancia de produccion.

### Modificado

- `infra/terraform/vpc.tf`: sin NAT Gateway ni subnets privadas (la
  instancia tiene IP publica propia, no la necesita) — elimina ~35
  USD/mes.
- `infra/terraform/security_groups.tf`: un solo security group (`app`,
  puertos 80/443 desde internet) en vez de los cinco anteriores
  (alb/ecs_tasks/rds/redis/opensearch).
- `infra/terraform/iam.tf`: un solo IAM role para la instancia EC2 (en vez
  de execution role + task roles de ECS), con `AmazonSSMManagedInstanceCore`
  para acceso remoto via SSM Session Manager (sin SSH).
- `infra/terraform/acm.tf`: se elimina el certificado ACM de
  `app./admin./api.` (Caddy emite esos via Let's Encrypt); solo queda el
  cert de CloudFront (`cdn.`, obligatorio en ACM porque CloudFront no
  soporta Let's Encrypt).
- `infra/terraform/secrets.tf`: se recrea el secret de `db-password` (antes
  vivia en `rds.tf`) — Postgres sigue necesitando password aunque ya no sea
  RDS.
- `infra/terraform/variables.tf`, `terraform.tfvars.example`: se quitan
  variables de ECS/RDS/ElastiCache (`backend_desired_count`,
  `db_instance_class`, `redis_node_type`, etc.), se agrega `instance_type`
  (default `t4g.small`) y `root_volume_size_gb`.
- `infra/terraform/outputs.tf`: se reemplazan los outputs de ALB/RDS/
  ElastiCache/ECS por `eip_public_ip` e `instance_id`.
- `infra/terraform/README.md`: reescrito completo para el flujo de deploy
  de instancia unica (conexion via SSM, armado de `.env.backend` con
  secrets de Secrets Manager, `docker-compose up`).
- `docs/adrs/ADR-015-infraestructura-deploy.md`: marcado como Superseded
  por ADR-020.

### Pendiente

- Backups de Postgres ya no son automaticos (eran de RDS) — falta un cron
  de `pg_dump` a S3 o snapshot de EBS antes de tener datos reales.
- Automatizar build+push a ECR y redeploy en CI (hoy manual, ver
  `infra/terraform/README.md`).
- Aprobar costo y correr `terraform apply` (requiere cuenta de AWS con
  metodo de pago) — sigue pendiente, ahora a ~20-25 USD/mes en vez de
  ~110-120.

---

## [0.28.0] - 2026-10-25

### Decisiones Tomadas

- **Dominio real confirmado: `obraya.com.ar`** (no `.com`). Se corrige la
  inconsistencia que habia entre `cors.config.ts` (`app.obraya.com`) y
  `.env.example`/SES (`obraya.com.ar`).
- Groundwork completo de Terraform para la infraestructura de ADR-015
  (ECS Fargate, RDS, ElastiCache, S3/CloudFront, ALB, ECR, Secrets Manager,
  IAM) en `infra/terraform/`. **No se corrio `terraform apply` todavia** —
  sigue pendiente la aprobacion de costo y las credenciales de AWS reales
  (ver `infra/terraform/README.md` para el orden de pasos y el estimado de
  costo mensual, ~110-120 USD con OpenSearch apagado).
- OpenSearch queda detras de la variable `enable_opensearch` (default
  `false`): tiene costo fijo aun sin trafico y `SearchService` ya cae a
  ILIKE en Postgres sin el — se prende mas adelante si el volumen de
  busquedas lo justifica, mismo criterio que Kafka/EKS en ADR-001/015.
- JWT_SECRET/JWT_REFRESH_SECRET/DATABASE_PASSWORD de produccion los genera
  Terraform (`random_password`) y los guarda en Secrets Manager — no hace
  falta generarlos a mano, y nunca van a coincidir con los valores de dev
  que circularon en el chat.

### Agregado

- `infra/terraform/bootstrap/`: bucket S3 + tabla DynamoDB para el remote
  state de Terraform (se aplica una sola vez, antes del resto).
- `infra/terraform/`: VPC (2 AZs, 1 NAT Gateway), security groups, ECR (2
  repos con lifecycle policy a 10 imagenes), ACM (cert ALB en sa-east-1 +
  cert CloudFront en us-east-1, SAN para app./admin./api./cdn.), ALB con
  listener rules por host header, RDS Postgres 16, ElastiCache Redis,
  OpenSearch opcional, S3+CloudFront para storage de productos (con Origin
  Access Control, bucket privado), Secrets Manager (JWT, DB password,
  placeholders de Mercado Pago/Firebase/Sentry), IAM (execution role +
  task roles separados para backend/frontend), ECS (cluster, task
  definitions, servicios).
- `infra/terraform/README.md`: orden de pasos completo (bootstrap →
  certificados → infra → build/push de imagenes → DNS → secrets →
  migration → smoke test), estimado de costo mensual, y que queda
  pendiente fuera de este Terraform (extender CI para deploy automatico,
  certificado de AFIP).

### Modificado

- `packages/backend/src/config/cors.config.ts`: dominios de produccion a
  `app.obraya.com.ar`/`admin.obraya.com.ar`.
- `packages/backend/.env.example`: comentario de `AWS_CLOUDFRONT_DOMAIN` a
  `.com.ar`.
- `infra/docker/Dockerfile.frontend`: agrega `ARG NEXT_PUBLIC_API_URL` +
  `ENV` antes del build de Next.js — sin esto, seteabarlo solo como
  variable de entorno en ECS no tiene efecto (Next.js inlinea
  `NEXT_PUBLIC_*` en el bundle de cliente en build time, no en runtime).
  Gap encontrado al escribir el Terraform, no habia sido notado antes.
- `.gitignore`: agrega `terraform.tfvars` y `*.tfplan`.

### Pendiente

- Aprobar costo y correr `terraform apply` (requiere cuenta de AWS con
  metodo de pago).
- Extender `.github/workflows/ci.yml` para build+push a ECR y
  `ecs update-service` automatico en merge a `main`.
- Decidir como montar el certificado de AFIP en la task de ECS (es un
  archivo, no un secret de tipo string — no entra en el patron de Secrets
  Manager usado para el resto).

---

## [0.27.0] - 2026-10-18

### Decisiones Tomadas

- **Fase 4c: entidad `Driver`** (ver `docs/specs/fase4c-entidad-driver.md`
  y ADR-019). Resuelve la limitación anotada en ADR-017: *"no hay entidad
  `Driver` separada, se sigue usando el rol `Logistica` como repartidor"*.
- **`Driver` es un perfil 1:1 que extiende `CompanyUser`** (PK =
  `companyUserId`, mismo patrón que `DriverLocation`/ADR-018), no una
  identidad nueva con login propio — se descartó esa alternativa porque no
  hay caso de uso hoy de repartidor sin cuenta de `CompanyUser`, y los
  transportistas externos futuros (Fase 4d) se integran contra una API
  externa, no contra un login de ObraYa.
- **Creación perezosa (lazy/upsert), sin historial de disponibilidad** —
  mismo criterio que ADR-017/018 de no construir especulativamente sin
  caso de uso real hoy.
- **La disponibilidad bloquea `claim`, no `unassign`/`Entregado`**:
  `OrdersService.claimOrder()` rechaza con `403` si el repartidor se marcó
  no disponible; sin fila en `Driver` se trata como disponible (default).

### Agregado

- Migration `CreateDrivers`: tabla `drivers` (`company_user_id` PK, FK a
  `company_users.id` `ON DELETE CASCADE`, `company_id` indexado,
  `vehicle_type` enum nullable, `license_plate`/`phone` nullables,
  `is_available` default `true`).
- `Driver` entity y `DriversService` (`getProfile`, `updateProfile`,
  `setAvailability`, `isAvailable`, `listForCompany`) en el módulo
  `logistics`.
- `GET/PUT /logistics/drivers/me`, `PUT /logistics/drivers/me/availability`
  (roles `Logistica`), `GET /logistics/drivers` (rol `Admin`, lista de
  repartidores de la empresa con su perfil).
- `OrdersService.claimOrder()` ahora valida `DriversService.isAvailable()`
  antes del `UPDATE` atómico existente (ADR-017).
- Frontend `/delivery`: switch de disponibilidad y formulario colapsable
  de perfil (vehículo/patente/teléfono), reemplaza el toggle "En línea"
  que antes era solo estado local.
- Frontend `/settings` (Admin): tabla de usuarios existente agrega columnas
  `Vehículo`/`Patente`/`Disponible` para filas con rol `Logistica` (resto
  de roles muestra `—`). No es pantalla nueva, mismo criterio que ADR-016.
- Tests nuevos en `drivers.service.spec.ts` (`getProfile`, `updateProfile`,
  `setAvailability`, `isAvailable`, `listForCompany`) y 1 test nuevo en
  `orders.service.spec.ts` (bloqueo de `claimOrder` por no disponibilidad).
- ADR-019 (`docs/adrs/ADR-019-entidad-driver-perfil.md`).

### Modificado

- `packages/backend/src/modules/logistics/logistics.module.ts` y
  `packages/backend/src/modules/orders/orders.module.ts`: dependencia
  circular resuelta con `forwardRef()` en ambos sentidos (`OrdersService`
  necesita `DriversService`, que ya dependía de `OrdersModule` desde
  ADR-018).
- `docs/roadmap-estado-actual.md`: sección Fase 4 actualizada — "entidad
  `Driver` separada" ya no es un gap pendiente.

### Verificado

- `npm run test --workspace=packages/backend` (scoped a `logistics` +
  `orders`): 45/45 tests.
- `npx tsc --noEmit` limpio en `packages/backend` y
  `packages/frontend`.
- `npx eslint` sobre `/delivery` y `/settings`: 0 errores (1 warning
  preexistente sin relación con este cambio).

---

## [0.26.0] - 2026-10-07

### Decisiones Tomadas

- **Fase 4b: tracking en vivo de repartidores** (ver
  `docs/specs/fase4b-tracking-repartidores.md` y ADR-018). Fase 4a dejó
  explícitamente fuera de alcance la geolocalización del repartidor; hoy
  `Admin`/`Logistica` ya pueden ver dónde está un repartidor con pedido
  activo asignado.
- Origen del dato de posición: **Geolocation API del navegador**, reusando
  la pestaña de `/delivery` que el repartidor ya tiene abierta — no se
  construye una app mobile de repartidor nueva (no existía ninguna, y no
  se justifica el desarrollo sin validar primero si el dato aporta valor).
- **Un solo registro por repartidor (upsert sobre `companyUserId`), sin
  tabla de historial** — mismo criterio que el claim atómico de ADR-017
  (no construir especulativamente sin caso de uso real hoy).
- **Polling REST (15s), no WebSockets** — mismo patrón que ya usa
  `/delivery` (`refetchInterval`); evita sumar infraestructura nueva
  (Socket.io + adapter Redis) sin volumen de tráfico que lo justifique.
- **Leaflet + OpenStreetMap, no Google Maps** — gratis, sin necesitar dar
  de alta facturación de Google Cloud en pre-seed. Google Maps sigue
  siendo la opción planeada para ruteo optimizado (Fase 4d).
- `GET /logistics/locations` cruza `DriverLocation` con pedidos `Despachado`
  activos en el momento de la consulta (vía `OrdersService.findActiveAssignments`,
  nuevo método de lectura), en vez de limpiar la fila al completar la
  entrega — evita mostrar la posición "vieja" de un repartidor que ya
  terminó de repartir.
- Visible solo para `Admin`/`Logistica` en el backoffice; fuera de alcance
  el tracking para el comprador (`/my-orders`).

### Agregado

- Migration `CreateDriverLocations`: tabla `driver_locations`
  (`company_user_id` PK, FK a `company_users.id` `ON DELETE CASCADE`,
  `company_id` indexado, `lat`/`lng`/`accuracy`/`recorded_at`).
- Módulo `logistics` (hasta ahora un stub vacío) con `DriverLocation`
  entity, `LogisticsService` (`upsertLocation`, `getActiveDriverLocations`)
  y `LogisticsController`.
- `PUT /logistics/location` (roles `Admin`, `Logistica`): reporta la
  posición propia.
- `GET /logistics/locations` (roles `Admin`, `Logistica`): devuelve
  repartidores con pedido activo asignado y su última posición reportada.
- `OrdersService.findActiveAssignments()`: nuevo método de lectura para que
  `LogisticsService` cruce posiciones con pedidos activos sin acceder
  directamente al repositorio de `Order` (comunicación entre módulos vía
  inyección de dependencias, ver `CLAUDE.md`).
- Frontend: `/delivery` reporta posición con `navigator.geolocation.watchPosition`
  (throttle ~15s) mientras hay un pedido activo asignado; best-effort, no
  bloquea el flujo si el permiso es denegado.
- Frontend: nueva pantalla `/delivery/map` (Admin/Logística) con componente
  `DriverMap` (Leaflet + OpenStreetMap, marcador custom), polling cada 15s.
  Nuevo ítem de navegación "Repartidores"/"Mapa" en el `Sidebar`.
- 9 tests nuevos en `logistics.service.spec.ts` (`upsertLocation`,
  `getActiveDriverLocations`) y 2 tests nuevos en `orders.service.spec.ts`
  (`findActiveAssignments`).
- ADR-018 (`docs/adrs/ADR-018-tracking-repartidores.md`).

### Modificado

- `packages/frontend/package.json`: nuevas dependencias `leaflet`,
  `react-leaflet@^4.2.1` (pineado por incompatibilidad de peer deps con
  React 18 — `react-leaflet@5` requiere React 19) y `@types/leaflet`.
- `packages/backend/src/app.module.ts`: `LogisticsModule` descomentado y
  registrado.
- `docs/roadmap-estado-actual.md`: sección Fase 4 actualizada para
  reflejar que el tracking en vivo ya está implementado (Fase 4b); quedan
  pendientes integración con transportistas y ruteo optimizado (Fase
  4c/4d).

### Verificado

- `npm run test --workspace=packages/backend`: 118/118 tests, 14 suites.
- `npm run lint --workspace=packages/backend`: 0 errores (13 warnings
  preexistentes, sin relación con este cambio).
- `npm run lint --workspace=packages/frontend`: 0 errores (warnings
  preexistentes, sin relación con este cambio).
- `npm run build --workspace=packages/backend`: build limpio.
- `npm run build --workspace=packages/frontend`: build limpio, 32 rutas
  generadas sin errores (incluye `/delivery/map` nueva).

---

## [0.25.0] - 2026-09-29

### Decisiones Tomadas

- **Fase 4a: asignación de pedidos a repartidores** (ver
  `docs/specs/fase4a-repartidores-asignacion.md` y ADR-017). El flujo
  previo de reparto (rol `Logistica`, rutas `/delivery`) no tenía
  asignación: cualquier usuario `Logistica` de la empresa veía y podía
  marcar como entregado cualquier pedido `Despachado`. Se agrega una capa
  de "claim": un pedido pasa a estar asignado a un repartidor específico,
  y solo ese repartidor (o un `Admin`) puede marcarlo `Entregado`.
- Se decide **no** crear una entidad `Driver` separada — se sigue usando
  el rol `Logistica` existente como concepto de repartidor (ver ADR-017,
  sección Decisión). Simplifica el modelo para el MVP; se puede revisar en
  fases posteriores si se necesita más metadata de repartidor.
- El "claim" se implementa como un `UPDATE` SQL condicional atómico
  (`WHERE assigned_driver_id IS NULL`), no como lectura-y-escritura ni
  lock explícito de fila — evita la carrera entre dos repartidores
  tomando el mismo pedido al mismo tiempo (ver ADR-017, Justificación).
- La comisión del repartidor (antes `COMMISSION = 0.08` hardcodeada en
  tres pantallas del frontend) pasa a ser configurable por empresa vía
  `Company.driverCommissionPercent` (default 8%, ver ADR-017).

### Agregado

- Migration `AddDriverAssignmentToOrders`: `orders.assigned_driver_id`
  (uuid, nullable, FK a `company_users.id`, `ON DELETE SET NULL`),
  `orders.assigned_at` (timestamp, nullable), `companies.driver_commission_percent`
  (int, default 8).
- `POST /orders/:id/claim` (roles `Admin`, `Logistica`): asigna el pedido
  al usuario autenticado si no tiene repartidor asignado; `409 Conflict`
  si ya fue tomado por otro.
- `PUT /orders/:id/unassign` (roles `Admin`, `Logistica`): libera la
  asignación. `Logistica` solo puede liberar sus propios pedidos tomados;
  `Admin` puede liberar cualquiera.
- `GET /orders` acepta nuevos filtros opcionales `unassigned` y
  `assignedToMe` (`OrderQueryDto`).
- Chequeo de propiedad en `PUT /orders/:id/status`: si el usuario es
  `Logistica` y el pedido está asignado a otro repartidor, se rechaza la
  transición a `Entregado` con `403 Forbidden`.
- 11 tests nuevos en `orders.service.spec.ts` cubriendo `claimOrder`,
  `unassignOrder` y el chequeo de propiedad en `updateStatus`.
- ADR-017 (`docs/adrs/ADR-017-asignacion-repartidores-claim-atomico.md`).

### Modificado

- `packages/shared/src/types/index.ts`: `Order.assignedDriverId`,
  `Order.assignedAt`, `Company.driverCommissionPercent`.
- Frontend: `/delivery`, `/delivery/[id]` y `/delivery/history` ahora usan
  el estado de asignación real del backend (queries separadas
  `unassigned`/`assignedToMe`, mutación de `claim` con manejo de
  conflicto 409) en vez de un botón "tomar pedido" que no persistía nada
  server-side; la comisión se lee de `Company.driverCommissionPercent` en
  las tres pantallas, ya no hardcodeada.
- `docs/roadmap-estado-actual.md`: sección Fase 4 actualizada para
  reflejar que la asignación y la comisión configurable ya están
  implementadas; quedan pendientes entidad `Driver`, tracking en vivo e
  integración con transportistas (Fase 4b/c/d).

### Verificado

- `npm run test --workspace=packages/backend`: 111/111 tests, 13 suites.
- `npm run lint --workspace=packages/backend`: 0 errores (14 warnings
  preexistentes, sin relación con este cambio).
- `npm run lint --workspace=packages/shared`: 0 problemas.
- `npm run lint --workspace=packages/mobile`: 0 errores (3 warnings
  preexistentes, sin relación con este cambio).
- `npm run build --workspace=packages/frontend`: build limpio, 31 rutas
  generadas sin errores.

---

## [0.24.1] - 2026-09-29

### Decisiones Tomadas

- **Step de lint en CI**: ahora que los 4 packages lintan limpio (ver
  `0.24.0`), se agrega `npm run lint --workspace=packages/X` a cada job
  de `.github/workflows/ci.yml`. Se agrega también un job `shared` nuevo
  (antes no tenía ningún job en CI) con solo el step de lint — su `build`
  (`tsc`) no se agrega porque el package no tiene `tsconfig.json` propio
  (gap preexistente, sin relación con lint, no resuelto en este cambio).

### Modificado

- `.github/workflows/ci.yml`: step de lint en los jobs `backend`,
  `frontend` y `mobile`; nuevo job `shared` (solo lint).
- `docs/checklist-deploy-produccion.md`: actualizado, CI ya incluye lint.

### Verificado

- `npm run lint --workspace=packages/X` con exit 0 en los 4 packages
  (mismos comandos que corre el workflow), corrido localmente antes de
  commitear.

---

## [0.24.0] - 2026-09-29

### Decisiones Tomadas

- **Corrección de `docs/roadmap-estado-actual.md`**: el doc tenía varias
  entradas desactualizadas marcando como pendiente trabajo que ya estaba
  resuelto. Se corrige la sección de deuda técnica: el reindexado masivo
  de Elasticsearch ya está implementado (`ProductsService.reindexAll()` +
  `POST /admin/search/reindex`, `SuperAdminGuard`, botón en
  `/superadmin/products`, ver ADR-007) — no era un gap real.
- **ESLint funcional en los 4 packages**: `backend`, `frontend`, `shared`
  y `mobile` no tenían configuración de ESLint utilizable (`npm run lint`
  fallaba o requería setup interactivo). Se agrega config legacy
  (`.eslintrc.js`/`.eslintrc.json`, formato compatible con ESLint 8.x) a
  los 4 packages. Cierra el gap anotado en
  `docs/checklist-deploy-produccion.md`.

### Agregado

- `packages/backend/src/modules/search/tests/search.service.spec.ts`: 14
  tests para `SearchService` (no existía ningún test — cubre creación de
  índice en `onModuleInit`, `indexProduct`, `deleteProduct`, `bulkIndex`,
  `search`, y comportamiento best-effort cuando Elasticsearch no está
  disponible).
- `.eslintrc.js` en `packages/backend`, `packages/shared`, `packages/mobile`;
  `.eslintrc.json` en `packages/frontend`.
- Script `lint` en `packages/mobile/package.json` (no existía).
- Dependencias `eslint`/`@typescript-eslint/*` (y `eslint-plugin-react`,
  `eslint-plugin-react-hooks@^5.2.0` en mobile) declaradas explícitamente
  como devDependencies en los packages donde solo estaban hoisteadas de
  forma implícita.

### Modificado

- `packages/shared/package.json`: script `lint` corregido a
  `eslint src --ext .ts` (sin el flag, ESLint 8 solo matcheaba `.js`).
- Correcciones mínimas para que el lint pase sin errores (sin cambios de
  comportamiento): `input-sanitizer.service.ts` (disable puntual de
  `no-control-regex`, regex de rango intencional), `afip.service.ts`
  (disable actualizado con el nombre de regla nuevo
  `no-require-imports`), `products.service.ts` (disable de
  `no-constant-condition` en el `while(true)` de paginación de
  `reindexAll`), `packages/mobile/app/company/[id].tsx` (se quitó un
  `!!` redundante dentro de un ternario que ya coacciona a boolean).
- `docs/roadmap-estado-actual.md` y `docs/checklist-deploy-produccion.md`:
  actualizados para reflejar que ambos gaps ya están resueltos.

### Verificado

- Jest backend: 100/100 tests OK (86 previos + 14 nuevos de `SearchService`).
- `nest build`, `next build` y `tsc --noEmit` (mobile) sin errores.
- `npm run lint` sin errores (0) en los 4 packages — solo warnings
  preexistentes y no bloqueantes (imports sin usar, `<img>` vs
  `next/image`, algún `exhaustive-deps`), dejados sin tocar a propósito.

---

## [0.23.0] - 2026-09-29

### Decisiones Tomadas

- **Permisos granulares por sección** (ver ADR-016): Logística ahora puede
  configurar zonas de entrega sin acceso a datos bancarios/perfil de la
  empresa, que siguen siendo Admin-only. Cierra el punto pendiente anotado
  en `docs/roadmap-estado-actual.md` ("permisos granulares por sección no
  verificados a fondo").
- `PUT /companies/:id` se divide en dos endpoints con DTOs validados
  (antes usaba `@Body() dto: any`, sin `class-validator`).

### Modificado

- `packages/backend/src/modules/users/users.controller.ts`: `PUT
  /companies/:id` (Admin, perfil+bancario) y nuevo `PUT
  /companies/:id/delivery-zones` (Admin o Logistica).
- `packages/backend/src/modules/users/users.service.ts`: `updateCompany` →
  `updateCompanyProfile` + `updateDeliveryZones`.
- `packages/frontend/src/app/(backoffice)/settings/page.tsx`: tarjetas de
  perfil/bancario visibles solo para Admin; tarjeta de zonas de entrega
  visible para Admin y Logistica, con guardado propio contra el nuevo
  endpoint; sección de usuarios oculta para no-Admin.
- `packages/frontend/src/components/layout/Sidebar.tsx`: nuevo link
  "Zonas de entrega" en el nav de Logistica.

### Agregado

- `packages/backend/src/modules/users/dto/update-company.dto.ts` y
  `update-delivery-zones.dto.ts`.
- `packages/backend/src/modules/users/guards/tests/roles.guard.spec.ts`
  (no existía ningún test de `RolesGuard`).
- `packages/backend/src/modules/users/tests/users.service.spec.ts`.
- `docs/adrs/ADR-016-permisos-granulares-zonas-entrega.md`.

### Verificado

- `nest build` y `next build` sin errores.
- Jest backend: 86/86 tests OK (80 previos + 6 nuevos).

---

## [0.22.0] - 2026-09-29

### Decisiones Tomadas

- **ETA de entrega real en el listado del marketplace** (`StoreCard.tsx`,
  web + mobile): reemplaza el placeholder heurístico ("cuantas más zonas,
  ETA más corta", en minutos, fuera de alcance explícito desde ADR-003 y
  ADR-008) por `minPromisedHours`/`maxPromisedHours` reales, agregados de
  `Company.deliveryZones` (ADR-012) — el mismo dato que ya usan
  `/shipping-quote` y el checkout, ahora también expuesto en el listado.
  Si la empresa no configuró zonas, muestra "A coordinar" en vez de inventar
  un rango.

### Modificado

- `packages/backend/src/modules/marketplace/marketplace-public.service.ts`:
  `toPublicCompany()` agrega `minPromisedHours`/`maxPromisedHours`.
- `packages/shared/src/types/index.ts`: `PublicCompany` agrega esos dos
  campos opcionales.
- `packages/frontend/src/components/marketplace/StoreCard.tsx` y
  `packages/mobile/src/components/StoreCard.tsx`: `placeholderEta()` →
  `formatDeliveryEta()`, usa los campos reales.
- `docs/adrs/ADR-012-config-logistica-zonas-envio.md`: nota de actualización
  documentando el cierre de este placeholder.

### Agregado

- 2 tests nuevos en `marketplace-public.service.spec.ts` (rango min/max con
  varias zonas, `undefined` sin zonas configuradas); test existente
  actualizado con los nuevos campos.

### Verificado

- `npx tsc --noEmit` sin errores en backend, frontend y mobile.
- Jest: 80/80 tests OK (78 previos + 2 nuevos).

---

## [0.21.0] - 2026-09-29

### Decisiones Tomadas

- **`StorageService` soporta S3 real**, cierra el último gap de código real
  (no solo de configuración) del checklist de deploy a producción
  (`docs/checklist-deploy-produccion.md`, sección 3). Antes solo sabía
  hablar con MinIO aunque `.env.example` sugería `AWS_S3_BUCKET`/
  `AWS_S3_REGION` como si fuera un toggle ya cableado.
- El modo se elige solo por configuración: si `AWS_S3_BUCKET`/
  `AWS_S3_REGION` están seteados usa S3 (via `@aws-sdk/client-s3`); si no,
  sigue usando MinIO como en dev — mismo patrón best-effort que
  `EmailService`/`NotificationsService`/`AfipService`. No requiere
  `AWS_ACCESS_KEY_ID`/`SECRET` explícitos: en producción (ECS Fargate, ver
  ADR-015) las credenciales las provee el IAM role de la task.
- URL devuelta: usa `AWS_CLOUDFRONT_DOMAIN` si está configurado, si no la
  URL directa de S3 (`https://<bucket>.s3.<region>.amazonaws.com/<key>`).

### Modificado

- `packages/backend/src/modules/products/storage.service.ts`: agrega el
  modo S3 (`PutObjectCommand`/`DeleteObjectCommand`) sin cambiar el
  contrato público (`uploadProductImage`/`uploadTechnicalSheet`/
  `deleteObject`) que ya usa `ProductsService`.
- `packages/backend/src/config/app.config.ts`: `storageConfig` agrega
  `s3Bucket`/`s3Region`/`cloudfrontDomain`.
- `packages/backend/.env.example`: descomenta y documenta las variables de
  S3/CloudFront de producción.
- `packages/backend/package.json`: agrega `@aws-sdk/client-s3`.

### Agregado

- `packages/backend/src/modules/products/tests/storage.service.spec.ts`: 6
  tests (modo MinIO por defecto, modo S3 con las env vars, URL de
  CloudFront, `deleteObject` en ambos modos, best-effort si MinIO no
  responde al iniciar).

### Verificado

- `npx tsc --noEmit` y `nest build` sin errores.
- Jest: 78/78 tests OK (72 previos + 6 nuevos de `StorageService`).

---

## [0.20.0] - 2026-09-29

### Decisiones Tomadas

- **ADR-015: AWS ECS Fargate como infraestructura de deploy**, no
  EKS/Kubernetes/ArgoCD como sugería ADR-001. Cierra el gap #4 del checklist
  de deploy (`docs/checklist-deploy-produccion.md`, sección 6): no existía
  ninguna decisión de dónde corre la app en producción. Mismo criterio de
  "empezar simple, escalar cuando el volumen lo justifique" que ya se usó
  para elegir Bull sobre Kafka en el MVP (ADR-001).
- RDS PostgreSQL, ElastiCache Redis, Amazon OpenSearch y S3+CloudFront
  reemplazan en producción a los contenedores self-hosted de
  `docker-compose.yml` (Postgres, Redis, Elasticsearch, MinIO). GitHub
  Actions reemplaza a ArgoCD como CI/CD (no aplica sin un cluster EKS).
- Provisionar los recursos de AWS en sí queda **fuera del alcance de este
  ADR** — tiene costo real y requiere acceso a la cuenta de AWS del
  proyecto, así que es un paso posterior que necesita aprobación explícita.

### Agregado

- `docs/adrs/ADR-015-infraestructura-deploy.md`.
- `infra/docker/Dockerfile.frontend`: build multi-stage para Next.js, sigue
  el mismo patrón que `Dockerfile.backend`.
- `packages/frontend/next.config.js`: `output: 'standalone'`, requerido por
  el Dockerfile para copiar solo lo mínimo a runtime.
- `.github/workflows/ci.yml`: build + test de backend, build de frontend y
  typecheck de mobile en cada PR y push a `main`. No incluye deploy (todavía
  no hay ECR/ECS a los que apuntar) ni lint (ningún package tiene config de
  ESLint, gap preexistente detectado de paso).

### Verificado

- Build de Next.js standalone genera `packages/frontend/.next/standalone`
  con `server.js` y su propio `node_modules` mínimo, como espera el
  Dockerfile.
- `docker build` de `Dockerfile.frontend` exitoso; contenedor levantado con
  `docker run` responde `HTTP 200` (con `PORT=3001`/`HOSTNAME=0.0.0.0`
  fijados explícitamente — el server standalone de Next.js escucha en el
  puerto 3000 por defecto si no se fija `PORT`, lo cual no coincidía con el
  `EXPOSE 3001` original).
- `.github/workflows/ci.yml` validado como YAML bien formado; los comandos
  que ejecuta (`npm run build`/`test` por workspace) se corrieron
  manualmente con éxito, incluyendo los 72 tests de backend sin `.env`
  presente (confirma que no dependen de configuración real).

---

## [0.19.0] - 2026-09-29

### Decisiones Tomadas

- **Migration inicial de TypeORM**: cierra el gap #1 del checklist de deploy
  a producción (`docs/checklist-deploy-produccion.md`, sección 2). El
  proyecto corrió siempre con `synchronize: true` en desarrollo y no existía
  ninguna migration todavía — un deploy tal cual antes de este cambio
  dejaba la base de producción sin tablas.
- Se generó con `typeorm migration:generate` contra un contenedor Postgres
  16 temporal y descartable (no contra la DB de desarrollo local, que ya
  tenía el schema sincronizado y el diff hubiera salido vacío), sin tocar
  ninguno de los stacks Docker existentes en la máquina (ni `obraya-*` de
  este repo ni `obraya_*` del otro checkout en `/Users/dely/obraya`).

### Agregado

- `packages/backend/src/database/migrations/1790689901672-InitialSchema.ts`:
  15 tablas (companies, company_users, products, product_variants, stock,
  stock_movements, prices, price_history, orders, order_items,
  order_messages, reviews, buyers, buyer_favorites, buyer_addresses) con
  sus enums, índices únicos y foreign keys.

### Verificado

- `migration:run` contra la DB temporal se ejecuta sin errores (TypeORM crea
  la extensión `uuid-ossp` automáticamente antes de correr las migrations).
- Un segundo `migration:generate` contra esa misma DB ya migrada devuelve
  "No changes in database schema were found" — confirma que el schema
  generado coincide exactamente con las entities actuales.
- `npx tsc --noEmit` sin errores en backend, frontend y mobile; `npx jest`
  72/72 tests OK (sin cambios de lógica de negocio en este pase).

---

## [0.18.0] - 2026-09-23

### Decisiones Tomadas

- **Checklist de deploy a producción** (`docs/checklist-deploy-produccion.md`),
  ver ADR-014. Cierra el tercer y último gap de la priorización de roadmap del
  2026-09-23 (fix de `/health` → observabilidad con Sentry → esto).
- **Fail-fast de configuración crítica**: la app ya no arranca en
  `NODE_ENV=production` con `JWT_SECRET`/`JWT_REFRESH_SECRET`/`DATABASE_PASSWORD`
  sin configurar o con el valor default de desarrollo.

### Agregado

- `validateProductionEnv()` (`config/validate-production-env.ts`), invocada en
  `main.ts` antes de crear la app. Verificado manualmente: sin `.env` presente
  (simulando un contenedor real con env vars inyectadas por el orquestador),
  `NODE_ENV=production node dist/main.js` corta inmediatamente con el error
  claro, sin intentar conectarse a la base de datos.
- `docs/checklist-deploy-produccion.md`: auditoría completa del estado actual
  (no de memoria) — secrets, integraciones externas pendientes de pasar a
  modo producción, y dos gaps grandes encontrados en la auditoría:
  - **No existe ninguna migration todavía** (`synchronize: true` corrió desde
    siempre en desarrollo) — la base de producción quedaría sin tablas si se
    despliega tal cual hoy.
  - **`StorageService` solo soporta MinIO**, nunca implementó S3 real pese a
    que `.env.example` sugería `AWS_S3_BUCKET`/`AWS_S3_REGION` como si fuera
    un toggle ya cableado.
  - Documentado también que no existe infraestructura de deploy (CI/CD,
    `docker-compose.prod.yml`, Dockerfile de frontend, SSL) — no asumir que
    solo falta completar variables de entorno.
- Test: `validate-production-env.spec.ts`.

### Corregido

- `migration:generate` en `packages/backend/package.json` no tenía el flag
  `-d` (nunca se había usado realmente, dado que no hay migrations todavía).

### Verificado

- `tsc --noEmit` limpio, `npx jest` 72/72 tests OK.

---

## [0.17.0] - 2026-09-23

### Decisiones Tomadas

- **Observabilidad mínima con Sentry**, ver ADR-013. Cierra el segundo gap
  identificado en la priorización de roadmap del 2026-09-23 (el primero fue el
  fix del health check en `[0.16.1]`): hasta ahora no había forma de enterarse
  de un error en producción sin revisar los logs de Winston a mano.

### Agregado

- `ErrorTrackingService` (`common/error-tracking/`): wrapper best-effort sobre
  `@sentry/node`, mismo patrón que `AfipService`/`EmailService` — si falta
  `SENTRY_DSN` queda deshabilitado silenciosamente y no bloquea nada.
- `AllExceptionsFilter`: filtro global de excepciones (`APP_FILTER`) que loguea
  todo error no controlado en Winston y reporta a Sentry solo los que son
  status `>= 500` o no son `HttpException` (los 400/404 de negocio no son
  incidentes).
- `process.on('uncaughtException'/'unhandledRejection')` en `main.ts` como red
  de seguridad para errores fuera del ciclo request/response. El primero
  cierra el proceso (`process.exit(1)`), el segundo solo loguea/reporta.
- `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE` en
  `.env.example`.
- Tests: `error-tracking.service.spec.ts`, `all-exceptions.filter.spec.ts`.

### Verificado

- `tsc --noEmit` limpio, `npx jest` 67/67 tests OK.
- Levantado el server localmente: sin `SENTRY_DSN` arranca con el warning
  esperado y `/api/v1/health` sigue respondiendo `200`; una ruta inexistente
  sigue devolviendo el 404 estándar de Nest a través del nuevo filtro.

---

## [0.16.1] - 2026-09-23

### Corregido

- **Bug en `/health`**: `MonitoringService.checkDatabase()` usaba el `AppDataSource`
  standalone de `database/data-source.ts` (pensado solo para el CLI de migrations),
  que nunca se inicializa en runtime. Esto hacía que `/api/v1/health` reportara
  `database.ok: false` (y `status: degraded`) permanentemente aunque la app
  funcionara bien — riesgo real si un orquestador (k8s/ECS) usa ese endpoint para
  liveness/readiness: reiniciaría contenedores sanos en un loop.
- Ahora usa el `DataSource` real de Nest/TypeORM vía `@InjectDataSource()`
  (disponible globalmente porque `TypeOrmCoreModule` es `@Global()`, no hace
  falta importar `TypeOrmModule` en `MonitoringModule`).
- Verificado manualmente: `/api/v1/health` contra la DB local ahora responde
  `database.ok: true`.

---

## [0.16.0] - 2026-09-23

### Decisiones Tomadas

- **Configuración logística por zona**, ver ADR-012. Reemplaza el viejo
  `Company.coverageZones: string[]` (solo códigos postales, usado como
  heurística de ETA en `StoreCard.tsx`) por `deliveryZones: DeliveryZone[]`,
  con costo de envío, tiempo estimado y tipo de flota por zona. El costo que
  se cobra siempre se calcula server-side en `OrdersService.create()`, nunca
  se confía en lo que informe el cliente; la cotización pública es solo
  informativa para mostrarla antes de confirmar el pedido.

### Agregado

- `DeliveryZone`/`FleetType`/`resolveDeliveryZone()` en `Company` entity
  (match exacto por código postal, sin geocoding). `coverageZones` queda como
  getter derivado para no romper `StoreCard.tsx`.
- `GET /public/companies/:id/shipping-quote?postalCode=X` (sin JWT, ver ADR-003).
- `Order.shippingCost`/`shippingZoneName`, sumados al `totalAmount` y a la
  preferencia de Mercado Pago cuando corresponde (ver ADR-007).
- Backoffice (`settings/page.tsx`): editor de zonas de entrega completo
  (nombre, flota, tiempo estimado, costo, códigos postales).
- Checkout (frontend + mobile, paridad completa): cotiza el envío por
  fabricante en el carrito al ingresar el código postal y lo suma al total.
- Tipos compartidos en `packages/shared`: `DeliveryZone`, `FleetType`,
  `ShippingQuote`, `Order.shippingCost`/`shippingZoneName`.

### Verificado

- `npx tsc --noEmit` sin errores en backend, frontend y mobile.
- Suite completa de Jest: 60 tests pasando (+3 nuevos para el cálculo de
  envío en `OrdersService.create()`: sin zona, con zona matcheando, y código
  postal fuera de zona).

---

## [0.15.0] - 2026-09-19

### Decisiones Tomadas

- **Reindexado masivo de Elasticsearch**: resuelve el riesgo pendiente anotado en
  ADR-007 (productos cargados con ES caído no aparecían en la búsqueda hasta editarse).
  Se expuso como acción manual de super-admin en vez de un job automático porque es un
  caso operativo puntual (ES se cayó y volvió a levantar), no algo que deba correr
  solo/periódicamente.

### Agregado

- `ProductsService.reindexAll()`: relee todos los productos de Postgres en batches de
  500 y los reindexa via `SearchService.bulkIndex()`. No hace nada si Elasticsearch no
  está disponible (`isAvailable()`).
- `POST /admin/search/reindex` (`AdminController`, protegido por `SuperAdminGuard`).
- Botón "Reindexar búsqueda" en `/superadmin/products` del frontend.

### Verificado

- `npx tsc --noEmit` sin errores en backend y frontend.
- Suite completa de Jest: 57 tests pasando (sin nuevos, no se agregó lógica de negocio
  con ramas condicionales más allá del guard de `isAvailable()` ya cubierto
  implícitamente por el resto de tests de `SearchService`).

---

## [0.14.0] - 2026-09-19

### Decisiones Tomadas

- **Email transaccional con AWS SES**, ver ADR-011. Se eligió SES sobre SendGrid porque
  el proyecto ya usa AWS para S3 y sa-east-1 como cloud target; reutiliza las mismas
  credenciales (`AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`). Mismo patrón best-effort
  que `NotificationsService`/`AfipService`: sin credenciales, el envío queda
  deshabilitado sin bloquear el flujo principal.

### Agregado

- `packages/backend/src/modules/email/` (`EmailModule`/`EmailService`): envío genérico
  de HTML por SES, más dos casos de uso concretos:
  - `UsersService.inviteUser()` ahora envía el link de invitación
    (`${FRONTEND_URL}/accept-invite?token=...`) al email invitado — antes generaba el
    token pero nadie lo recibía.
  - `OrdersService.updateStatus()` envía un email al comprador en paralelo al push de
    FCM existente (mismos estados: Aceptado/Preparación/Despachado/Entregado/Cancelado).
- Variables de entorno: `AWS_SES_REGION`, `EMAIL_FROM`.

### Verificado

- `npx tsc --noEmit` sin errores en `packages/backend`.
- Suite de Jest actualizada (mock de `EmailService` en `orders.service.spec.ts`).

---

## [0.13.0] - 2026-09-03

### Decisiones Tomadas

- **Integración AFIP completa** (checksum de CUIT + arquitectura de módulo + facturación
  electrónica real), ver ADR-010. Se optó por el patrón best-effort ya usado por
  `PaymentsService`/`NotificationsService`: el módulo se deshabilita solo si faltan
  credenciales, sin bloquear el resto de la app.
- **Solo Factura B/C, nunca Factura A**: `Buyer` no tiene CUIT propio (siempre consumidor
  final ante AFIP), así que Factura A no es posible con el modelo de datos actual.
  Documentado como limitación conocida en ADR-010, no como bug.
- **Disparador de facturación: transición a `Despachado`** (no `Aceptado` ni `Entregado`):
  es el estado más cercano al movimiento real de la mercadería y no puede revertirse a un
  estado anterior, evitando el riesgo de tener que anular una factura ya emitida.
- **Sin migration manual**: se siguió la convención ya establecida en el repo (carpeta
  `migrations/` vacía, `synchronize: true` en desarrollo) para los nuevos campos de
  `Company` y `Order`.

### Agregado

- `packages/backend/src/common/validators/cuit.validator.ts`: checksum real de CUIT
  (mod 11) + decorador `@IsValidCuit()`, aplicado en `RegisterCompanyDto`.
- `packages/backend/src/modules/afip/` (`AfipModule`/`AfipService`): wrapper sobre
  `@afipsdk/afip.js` — `getTaxpayerDetails()` (padrón, best-effort) y `createInvoice()`
  (Factura B/C vía WSFEv1, `ElectronicBilling.createNextVoucher`). Funciona out-of-the-box
  en `AFIP_ENV=testing` contra los servidores reales de homologación de AFIP usando el
  CUIT público `20409378472`, sin certificado propio.
- `Company.ivaCondition` (`RESPONSABLE_INSCRIPTO` | `MONOTRIBUTO` | `EXENTO`): determina
  el tipo de factura a emitir.
- `Order` agrega `afipCae`, `afipCaeExpiration`, `afipInvoiceNumber`, `afipInvoiceType`,
  `afipStatus` (mismo patrón que los campos `mp*` de Mercado Pago, ver ADR-007).
- `UsersService.registerCompany()` valida el CUIT contra el padrón de AFIP (best-effort,
  no bloqueante). `OrdersService.updateStatus()` emite la factura al pasar a `Despachado`
  (best-effort, no bloquea el cambio de estado si AFIP falla).
- Variables de entorno: `AFIP_CUIT`, `AFIP_PTO_VTA` (`AFIP_CERT_PATH`/`AFIP_KEY_PATH`/
  `AFIP_ENV` ya existían declaradas sin usar).

### Verificado

- `npx tsc --noEmit` sin errores en `packages/backend`.
- Suite completa de Jest: 57 tests pasando (incluye 6 nuevos de checksum de CUIT y 7 de
  `AfipService`, más el ajuste del mock de `AfipService`/`Company` en
  `orders.service.spec.ts` para la nueva dependencia).

---

## [0.12.0] - 2026-09-03

### Decisiones Tomadas

- **Cierre de paridad mobile vs. frontend**: `packages/mobile` ya tenía cuenta de
  comprador real y libreta de direcciones al día; faltaban favoritos, rating
  real/reseñas y Mercado Pago en checkout. Se replicaron los tres siguiendo el patrón
  ya establecido ("espejo" del frontend, mismos endpoints y tipos de `@obraya/shared`).
  Se descartó replicar la home dinámica de ADR-008/ADR-009 en mobile: su home
  (`app/(tabs)/index.tsx`) es la grilla de búsqueda del marketplace, arquitectónicamente
  distinta de la home promocional de `packages/frontend/src/app/page.tsx` (ver ADR-005).
  Ver addendum en ADR-005.

### Agregado

- **Favoritos en mobile**: `src/lib/favorites.ts`, `src/hooks/useFavorites.ts`,
  `app/favorites.tsx`, botón de corazón en `StoreCard`, `ProductCard`, `Header` y en el
  perfil logueado. Registrado en el stack raíz (`app/_layout.tsx`).
- **Rating real en mobile**: `StoreCard` reemplaza el placeholder de rating por
  `averageRating`/`reviewCount` reales; formulario de calificación (estrellas +
  comentario opcional, modo lectura si ya existe reseña) en `app/my-orders/[id].tsx`
  cuando el pedido está `Entregado`; badge de rating + lista de reseñas de compradores
  en `app/company/[id].tsx`.
- **Mercado Pago en checkout mobile**: tercera opción de pago en `app/checkout.tsx`
  (antes solo efectivo/transferencia); el método viaja como campo real `paymentMethod`
  al crear el pedido (antes viajaba como texto libre embebido en `notes`). Si el pedido
  devuelve `paymentUrl`, se abre con `Linking.openURL` (equivalente mobile de
  `window.location.href` en web) y el comprador queda en `/order-confirmation` dentro
  de la app.

### Verificado

- Mobile: `npx tsc --noEmit` sin errores.
- Frontend: `npx tsc --noEmit` sin errores (sin cambios funcionales, solo verificación
  de que no se rompió nada en este pase).

---

## [0.11.0] - 2026-09-03

### Decisiones Tomadas

- **Banners de promos reutilizando `Price.scheduledDiscount`**: en vez de crear una
  entidad/CMS de banners administrable, se detectó que ya existía un dato real de
  "producto en oferta ahora" (`scheduledDiscount`, usado desde el MVP de precios para
  resolver el precio final) que ningún fabricante estaba comunicando en el home
  todavía. Ver ADR-009.

### Agregado

- **`GET /public/promotions`**: productos con `scheduledDiscount` activo ahora
  (dentro de su rango `startDate`/`endDate`), de empresas activas.
  `MarketplacePublicService.findActivePromotions()`.
- **Carrusel de promos dinámico** en el home (`app/page.tsx`): muestra ofertas reales
  con precio final/tachado y navega al producto al hacer click; si no hay ninguna
  promo activa, cae a los 3 banners genéricos de propuesta de valor que ya existían
  (no se oculta la sección para no dejar el hero vacío).
- Nuevo tipo compartido `PromotionBanner` en `packages/shared`.

### Verificado

- Backend: `npx tsc --noEmit` sin errores. `npx jest` — 44/44 tests OK (4 suites).
- Frontend: `npx tsc --noEmit` sin errores.

---

## [0.10.0] - 2026-09-03

### Decisiones Tomadas

- **Rating real antes que home dinámica**: `docs/specs/marketplace-comprador.md`
  marcaba "Home más dinámica" (#5, incluye "fabricantes mejor calificados") y
  "Rating y tiempo de entrega reales" (#6) como pendientes. Se resolvió primero #6
  porque #5 depende de tener un rating real para poder ordenar por calificación. Ver
  ADR-008 para el detalle completo.

### Agregado

- **Módulo de reseñas** (`packages/backend/src/modules/reviews/`): entidad `Review`
  (un pedido admite una sola reseña, solo calificable en estado `Entregado` y por su
  propio comprador), `POST /buyer-reviews`, `GET /buyer-reviews/mine`,
  `GET /public/companies/:id/reviews`.
- **Rating real en el marketplace público**: `GET /public/companies` y
  `GET /public/companies/:id` devuelven `averageRating`/`reviewCount` agregados desde
  `Review` (antes eran un placeholder determinístico en el frontend). `StoreCard.tsx`
  y la ficha de fabricante muestran el rating real ("Nuevo" si todavía no tiene
  reseñas); nueva sección de reseñas en la ficha de fabricante.
- **Calificar pedido**: en `/my-orders/:id`, si el pedido está `Entregado`, formulario
  de estrellas + comentario opcional; si ya fue calificado, se muestra en modo lectura.
- **Home dinámica**: sección "Pedí de nuevo" (productos de pedidos previos del
  comprador logueado, re-resueltos contra el catálogo actual para precio/imagen
  vigentes) y sección "Mejor calificados" (top 6 empresas por `averageRating`, ambas
  ocultas si no hay datos para mostrar).

### Verificado

- Backend: `npx tsc --noEmit` sin errores. `npx jest` — 42/42 tests OK (4 suites).
- Frontend: `npx tsc --noEmit` sin errores.

---

## [0.9.0] - 2026-09-02

### Decisiones Tomadas

- **Consolidacion de dos historias de git independientes sobre el mismo remoto**
  (`lunamarie11/obraya`): se detecto que existia una segunda codebase (Prisma,
  sin logica de negocio de Fase 1 ni mobile) con integraciones reales de pagos,
  notificaciones, busqueda y seguridad que esta codebase (TypeORM, con toda la
  logica de negocio y tests) no tenia. Se decidio consolidar sobre esta
  codebase como linea principal y portar manualmente esas piezas desde la otra
  (preservada integra en la rama `legacy/prisma-v1`). Ver ADR-007 para el
  detalle completo de cada pieza portada y las decisiones de diseno.

### Agregado

- **Mercado Pago real** (Checkout Pro): `PaymentsService`/`PaymentsController`
  (`packages/backend/src/modules/payments/`), webhook `POST /payments/webhook`.
  `Order` gana `paymentMethod`, `mpPreferenceId`, `mpPaymentId`, `paymentUrl`,
  `paymentStatus`. Checkout del frontend agrega Mercado Pago como tercera
  opcion real de pago y redirige a `paymentUrl` cuando corresponde.
- **Push notifications con Firebase FCM**: `NotificationsService`
  (`packages/backend/src/modules/notifications/`), hook en
  `OrdersService.updateStatus()`. `Buyer` gana `fcmToken`; nuevo endpoint
  `POST /buyer-auth/fcm-token`.
- **Busqueda con Elasticsearch**: `SearchService`
  (`packages/backend/src/modules/search/`), indexado en
  `ProductsService.create/update/remove`, usado por
  `MarketplacePublicService.findAllProducts()` cuando hay termino de busqueda
  y Elasticsearch esta disponible (con fallback automatico a `ILIKE` sobre
  Postgres si no lo esta).
- **Seguridad de produccion**: `SecureValidationPipe` + `InputSanitizerService`
  + `SanitizeMiddleware` (sanitizacion contra XSS/inyeccion), `CorsConfig` por
  entorno, `ThrottlingModule` (rate limiting por endpoint, `auth` aplicado a
  login de empresas y compradores), logging con Winston (rotacion de
  archivos), `helmet()`.

### Verificado

- Backend: `npx tsc --noEmit` sin errores. `npx jest` — 34/34 tests OK.
- Frontend: `npx tsc --noEmit` sin errores.

## [0.8.0] - 2026-08-31

### Decisiones Tomadas

- **Libreta de direcciones del comprador** (backlog #3 de
  `docs/specs/marketplace-comprador.md`): se descarto la opcion de guardarlas
  solo en `localStorage` (evaluada como paso intermedio en el backlog) y se
  implemento directamente con persistencia real en el backend, ya que la
  entidad `Buyer` con JWT propio ya existe desde ADR-006 y permite scopear las
  direcciones de forma segura sin depender del dispositivo/navegador.
- Una direccion por comprador puede marcarse como predeterminada
  (`isDefault`); al crear o editar una direccion con `isDefault: true` se
  desmarca automaticamente cualquier otra direccion default del mismo buyer.

### Agregado

- Backend: entidad `BuyerAddress` (`packages/backend/src/modules/buyers/entities/buyer-address.entity.ts`),
  sin FK dura a `Buyer` (mismo criterio que `Order.buyerId`, ver ADR-006).
  `BuyerAddressesService`/`BuyerAddressesController` (`GET/POST/PATCH/DELETE
  /buyer-addresses`), guardado con `BuyerJwtAuthGuard` y siempre scopeado por
  el `buyerId` del JWT.
- Frontend: `lib/addresses.ts` (`getBuyerAddresses`, `createBuyerAddress`,
  `deleteBuyerAddress`). `isBuyerRoute()` en `lib/api.ts` ahora incluye
  `/buyer-addresses` para usar el JWT de `Buyer` en esas rutas. `/checkout`
  (Step 0) muestra las direcciones guardadas como tarjetas seleccionables
  (con badge "Predeterminada" y borrado), permite agregar una nueva direccion
  con opcion de guardarla, y preselecciona la default al cargar.
- Mobile (`packages/mobile`): mismo flujo espejado — `src/lib/addresses.ts`,
  `isBuyerRoute()` actualizado en `src/lib/api.ts`, integracion equivalente en
  `app/checkout.tsx` con componentes nativos (`TouchableOpacity` en vez de
  botones/checkbox HTML).

### Verificado

- Backend: `npx tsc --noEmit` sin errores. Smoke test manual de
  `POST/GET /buyer-addresses` (200 con token de `Buyer` valido).
- Frontend: `npx tsc --noEmit` sin errores.
- Mobile: `npx tsc --noEmit` sin errores.

## [0.7.0] - 2026-08-31

### Decisiones Tomadas

- **Cuenta de comprador real, reemplazando el historial liviano de ADR-004** (ver
  ADR-006): se detecto que el checkout dependia de una sesion de `CompanyUser`
  (tipicamente la cuenta demo `buyer@obraya.com`) y creaba los pedidos bajo la empresa
  del usuario logueado en vez de la empresa vendedora — un bug de atribucion heredado
  del hack original. Se implemento una entidad `Buyer` real con su propio JWT
  (`'jwt-buyer'`), separado del JWT de `CompanyUser`, sin tocar guards ni rutas
  existentes del backoffice.
- Registro/login de comprador simple: nombre, email, password (sin verificacion de
  email en este pase).
- Checkout con **cuenta obligatoria** (no se habilita guest checkout en este pase).
- El carrito ahora trackea `companyId` por item (`CartItem.companyId`) y el checkout
  agrupa por fabricante: si el comprador tiene productos de varias empresas en el
  carrito, se crea un pedido por empresa contra `POST /buyer-orders`.

### Agregado

- Backend: modulo `buyers` (`packages/backend/src/modules/buyers/`) — entidad `Buyer`,
  `BuyersService` (bcrypt, 12 rounds, mismo patron que `UsersService`),
  `BuyerAuthService`/`BuyerAuthController` (`/buyer-auth/register|login|refresh|demo`),
  `BuyerJwtStrategy`/`BuyerJwtAuthGuard` (estrategia Passport `'jwt-buyer'`).
- Backend: `CreateOrderDto.companyId` ahora es explicito y obligatorio (antes se
  inferia de la sesion de `CompanyUser`). Nuevo `BuyerOrdersController`
  (`/buyer-orders`, guardado con `BuyerJwtAuthGuard`) con create/list/detail
  scopeados al `buyerId` del JWT.
- Frontend: `lib/buyer-auth.ts` (sesion de comprador en `localStorage`, claves
  separadas de `lib/auth.ts` para no pisar la sesion de `CompanyUser` en el mismo
  navegador) y soporte de token dual en el interceptor de `lib/api.ts` (rutas
  `/buyer-auth` y `/buyer-orders` usan el JWT de `Buyer`).
- Frontend: paginas `/account` (login + login demo) y `/account/register`.
- Frontend: `/my-orders`, `/my-orders/[id]`, `/checkout` y `/order-confirmation`
  migrados a `GET`/`POST /buyer-orders`. `/order-confirmation` acepta multiples
  `orderIds` (uno por fabricante).
- Frontend: `lib/cart.ts` con `CartItem.companyId` y `getCartGroupedByCompany()`.
  `BottomTabBar` y `MarketplaceHeader` usan la sesion de `Buyer` en vez de la de
  `CompanyUser` para el tab/boton "Perfil".
- Script `seed-users.ts`: siembra un comprador demo (`comprador@obraya.com`).

### Eliminado

- `packages/frontend/src/lib/orders.ts` (historial en `localStorage` de ADR-004, ya
  no se usa).

### Verificado

- Backend: `npx tsc --noEmit` sin errores. Smoke test manual de
  `POST /buyer-auth/register`, `POST /buyer-auth/login`, `GET /buyer-orders`
  (200 con token valido, 401 sin token).
- Frontend: `npx tsc --noEmit` sin errores.

- Mobile (`packages/mobile`): mismo flujo espejado con AsyncStorage —
  `src/lib/buyer-auth.ts`, interceptor de token dual en `src/lib/api.ts`,
  `CartItem.companyId` + `getCartGroupedByCompany()` en `src/lib/cart.ts`,
  `checkout.tsx`/`order-confirmation.tsx` multi-fabricante, `my-orders` contra
  `/buyer-orders`. Login/registro de comprador se unifico en `app/(tabs)/profile.tsx`
  (reemplaza el login demo de `CompanyUser` que tenia antes), en vez de crear rutas
  nuevas, ya que esa pantalla ya era el unico punto de auth del arbol de mobile.
  `src/lib/orders.ts` (historial de ADR-004) se elimino por quedar sin uso.

### Pendiente

- Probar `packages/mobile` en Metro/un simulador real (no disponible en este
  entorno) — sigue siendo el mismo riesgo abierto que ADR-005.
- Libreta de direcciones, favoritos, pagos reales via MercadoPago (backlog sin
  cambios, ver `docs/specs/marketplace-comprador.md`).

## [0.6.0] - 2026-08-31

### Decisiones Tomadas

- **Bootstrap completo de `packages/mobile`** (ver ADR-005): el scaffold estaba vacio
  (solo dependencias declaradas, cero archivos de codigo). Se construyo una app Expo
  Router con paridad funcional respecto al flujo de comprador de `packages/frontend`,
  reusando la misma API y los mismos tipos de `@obraya/shared`. Se opto por
  `StyleSheet` + `src/theme.ts` en vez de NativeWind, ya que este entorno no puede
  validar configuracion de Metro/Babel (razonado en detalle en ADR-005).

### Agregado

- `packages/mobile/src/lib/*`: version AsyncStorage de `api.ts`, `auth.ts`, `cart.ts`,
  `orders.ts` y `marketplace.ts`, espejo de sus equivalentes en `packages/frontend`.
- `packages/mobile/src/theme.ts`: tokens de diseno (colores, radios, sombras, colores
  de estado de pedido) alineados a `globals.css` del frontend.
- `packages/mobile/src/components/*`: `ProductCard`, `StoreCard`, `CategoryChips`,
  `OrderStatusStepper`, `StatusBadge`, `Header`, `CartStickyBar`.
- Navegacion: `app/_layout.tsx` (stack raiz + `QueryClientProvider`) y
  `app/(tabs)/_layout.tsx` (tabs Home/Pedidos/Carrito/Perfil, mismo mapa que
  `BottomTabBar` del frontend).
- Pantallas: home/marketplace (busqueda, categorias, grilla, paginacion), ficha de
  tienda (`company/[id]`), detalle de producto (`product/[id]`), carrito, checkout
  (3 pasos), order-confirmation, `my-orders` (lista + detalle con tracking y "repetir
  pedido"), perfil con login demo (mismas cuentas que `DemoCredentials` del frontend).
- Scripts `dev:mobile` y `typecheck:mobile` en el `package.json` raiz.

### Verificado

- `npm install --workspace=packages/mobile` y `npx tsc --noEmit` (dentro de
  `packages/mobile`) corren sin errores. No se probo en Metro/simulador — ver riesgos
  en ADR-005.

### Pendiente

- Ejecutar la app en Metro/un simulador real para validar layout y modulos nativos
  (`react-native-reanimated`, `gesture-handler`).
- Favoritos, libreta de direcciones y perfil completo en mobile — mismo backlog
  pendiente que la version web (`docs/specs/marketplace-comprador.md`).

## [0.5.0] - 2026-08-31

### Decisiones Tomadas

- **Historial de "Mis pedidos" del comprador, sin entidad `Buyer`** (ver ADR-004):
  investigado el backend, no existe login/registro de compradores ni FK real de
  `Order.buyerId` (queda comentado como "Fase 2" en la entity). En vez de construir
  esa entidad ahora, se implementa un historial liviano por navegador (`lib/orders.ts`,
  `localStorage`) que reutiliza `GET /orders/:id` sin tocar backend ni guards.
- Se creo `docs/specs/marketplace-comprador.md` consolidando el backlog priorizado de
  la experiencia de comprador (favoritos, libreta de direcciones, pagos reales, rating
  real, etc.), ya que no existia spec formal para ese modulo.
- `packages/shared/src/types/index.ts`: `Order` y `OrderItem` se extendieron con
  campos que ya existian en las entities del backend pero no estaban tipados
  (`buyerName`, `buyerEmail`, `buyerPhone`, `deliveryAddress`, `rejectionReason`,
  `productName`, `productSku`, `discountPercent`) para que las paginas nuevas no
  necesiten `any`.

### Agregado

- **`/my-orders`**: listado real de pedidos del comprador (reemplaza el placeholder del
  tab "Pedidos" del bottom nav, que apuntaba a `/order-confirmation`). Se usa el
  prefijo `my-` porque `/orders` ya lo usa el listado de pedidos del backoffice del
  vendedor.
- **`/my-orders/[id]`**: detalle de pedido con `OrderStatusStepper`, direccion de
  entrega, items y accion "Repetir pedido" (recarga los items al carrito).
- Checkout (`/checkout`) ahora guarda el `orderId` creado en el historial local antes
  de redirigir a `order-confirmation`.

### Pendiente

- Cuenta de comprador real (`Buyer`), libreta de direcciones, favoritos, home mas
  dinamica, rating/ETA reales y pagos con MercadoPago — ver backlog priorizado en
  `docs/specs/marketplace-comprador.md`.
- El historial de `/my-orders` queda atado al dispositivo/navegador hasta que exista
  `Buyer` (limitacion documentada en ADR-004).

---

## [0.4.0] - 2026-07-21

### Decisiones Tomadas

- **Endpoint público de solo lectura para el marketplace del comprador** (ver ADR-003): `GET /products` y `GET /products/:id` estaban scopeados al `companyId` del JWT (son en realidad la API de inventario del backoffice). Se agregó un módulo `MarketplaceModule` nuevo y aditivo (`/public/companies`, `/public/companies/:id`, `/public/companies/:id/products`, `/public/products`, `/public/products/:id`) sin tocar los controllers guardados existentes.
- **Rating y tiempo estimado de entrega son placeholders de frontend**, no campos nuevos en `Company` — se derivan de forma estable (hash del id / cantidad de `coverageZones`) hasta que exista un modelo real de reviews/logística.
- **Guest checkout no se habilita en este pase**: el checkout sigue requiriendo sesión autenticada (vía demo-login), tal como ya funcionaba.
- **Fix de infraestructura de tests del backend**: `tsconfig.json` tenía `"types": []`, lo que le sacaba los tipos de Jest a `ts-jest` y rompía silenciosamente toda la suite (`npx jest` fallaba con "Cannot find name 'expect'"). Se movió a `"types": ["node", "jest"]`.
- **`packages/shared/src/types/index.ts`** se extendió con `PublicCompany`, `PublicProduct` y un alias `OrderStatus` — primer consumo real de tipos compartidos desde las páginas de comprador (antes usaban `any`).
- **Bug encontrado en QA manual (cuenta demo `buyer@obraya.com`) y corregido**: el detalle de producto reutilizaba `GET /stock/:id`, scopeado al `companyId` del JWT (pensado para que cada empresa vea su propio inventario). Con el catálogo público cruzando empresas, cualquier usuario logueado veía "sin stock" en productos que no fueran de su propia empresa, aunque tuvieran stock real — rompía "Agregar al carrito" en casi todo el marketplace nuevo. Se agregó `availableStock` a `GET /public/products/:id` (suma de `quantity - reservedQuantity` de todos los depósitos, sin scoping por empresa ni exponer detalle interno) y el frontend dejó de llamar al endpoint viejo. Detalle completo en ADR-003.

### Agregado

- **Rediseño completo de la experiencia de comprador** (Rappi/PedidosYa aplicado a materiales de construcción), sin tocar `(backoffice)` ni `superadmin`:
  - Home (`/`): buscador prominente, chips de categoría, carrusel de promos, grid de fabricantes/distribuidores real (`StoreCard`).
  - Vista de fabricante (`/marketplace/[companyId]`): catálogo agrupado por categoría con buscador interno.
  - Marketplace (`/marketplace`): pasa a ser búsqueda global cruzando todas las empresas activas, ahora funciona realmente para un visitante anónimo.
  - Detalle de producto: usa el endpoint público (con resolución de precio y stock disponible por variante/cantidad, sin requerir sesión ni scoping por empresa).
  - Carrito: barra flotante inferior (`CartStickyBar`) que aparece apenas se agrega un ítem, con contador y total.
  - Checkout: pasos reordenados a Dirección → Método de pago → Resumen, con edición inline de cantidades; se corrigió que se descartaba el `id` del pedido creado.
  - Seguimiento de pedido: `order-confirmation` ahora muestra el pedido real con un stepper visual de 5 estados (`OrderStatusStepper`), reutilizando el enum de `OrderStatus` sin tocar la lógica de transiciones del backend.
  - Bottom tab bar mobile (Home/Pedidos/Carrito/Perfil), oculto en desktop vía `md:hidden`, sin sistema de feature flags.
- Fix puntual: `DemoCredentials` no guardaba `user` ni las cookies de sesión (solo los tokens), por lo que el header seguía mostrando "Ingresar" después del demo-login. Se extrajo `persistSession()` en `lib/auth.ts`, reutilizada por `login()` y el demo-login.

### Pendiente

- Pagos reales (MercadoPago) — el paso de "Método de pago" en checkout es solo UI.
- Listado real de "Mis pedidos" (el tab "Pedidos" del bottom nav es un placeholder).
- `CreateOrderDto` sigue confiando en `unitPrice`/`discountPercent` enviados por el cliente sin re-resolverlos server-side.
- `packages/shared` sigue teniendo interfaces (`Company`, `Price`) desactualizadas respecto a las entidades reales — no se reconciliaron en este pase.

---

## [0.3.0] - 2026-04-09

### Decisiones Tomadas

- **App Router de Next.js 14:** Se usa el sistema de rutas con carpetas `(auth)` y `(backoffice)` como route groups para separar layouts sin afectar la URL.
- **Token en localStorage:** Decisión de MVP. En v2 migrar a httpOnly cookies para protección contra XSS. El middleware actualmente verifica cookie (no localStorage) — en v2 unificar.
- **React Query para estado server:** Todo dato del servidor se maneja con `useQuery`/`useMutation`. Sin Redux ni Context para datos remotos.
- **Precios en centavos en el frontend:** `formatARS()` convierte centavos a pesos ARS con `Intl.NumberFormat`. Nunca se hace aritmética en la UI con los valores raw.
- **22/22 tests pasando:** PricesService (8 tests: descuentos scheduled, por volumen, precedencia) y OrdersService (14 tests: transiciones válidas e inválidas, cancelación, mensajes).

### Agregado

- **Tests unitarios (22 tests, 0 fallos):**
  - `prices.service.spec.ts`: 8 casos para resolución de descuentos (volumen, programado, precedencia, fuera de fecha)
  - `orders.service.spec.ts`: 14 casos para flujo de estados (transiciones válidas/inválidas, cancelación con/sin motivo, mensajes en estado final)

- **Infraestructura:**
  - MinIO agregado al `docker-compose.yml` (puerto 9000 API, 9001 consola web)
  - `jest.config.js` configurado para el backend

- **Frontend Next.js 14 (App Router):**
  - Route groups `(auth)` y `(backoffice)` con layouts separados
  - `globals.css` con Tailwind + clases reutilizables (`.card`, `.btn-primary`, `.badge-*`)
  - `lib/api.ts`: cliente Axios con interceptor de token y auto-refresh
  - `lib/auth.ts`: login, register, logout, getStoredUser
  - Sidebar con navegación activa y color de marca (naranja ObraYa)
  - Header con avatar de usuario y rol
  - **Páginas implementadas:**
    - `/login` — formulario de login con manejo de errores
    - `/register` — registro de empresa + admin con confirmación
    - `/dashboard` — KPIs con selector de período (hoy/semana/mes), comparativa vs anterior, top productos, alerta de bajo stock
    - `/orders` — tabla paginada con filtros por estado y búsqueda, badges de estado con color
    - `/products` — grid de productos con imágenes, variantes, edición y desactivación
    - `/stock` — tabla de stock con highlight de bajo stock
    - `/reports` — descarga directa de CSV de ventas (con rango de fechas) y stock
  - `middleware.ts` para protección de rutas (redirige a /login si no hay token)
  - `tailwind.config.ts` y `next.config.js` configurados

### Pendiente

- Páginas de detalle: `/orders/:id` (detalle + chat), `/products/:id` (edición + upload imágenes)
- Página `/products/new` (formulario de creación)
- Página `/settings` (usuarios de la empresa, invitaciones)
- Migrar auth de localStorage a httpOnly cookies
- Instalar dependencias frontend (`npm install` en packages/frontend)

---

## [0.2.0] - 2026-04-09

### Decisiones Tomadas

- **Precios en centavos:** `basePrice` se almacena como entero (bigint) en centavos de ARS para evitar errores de punto flotante. $1500 → 150000. Se convierte a decimal solo al exportar.
- **Descuento programado tiene precedencia sobre volumen:** Si hay un descuento activo por fecha, no se aplica el de volumen. Evita conflictos y es el comportamiento más predecible para el usuario.
- **Soft delete en Orders nunca:** Los pedidos no se eliminan, solo se cancelan con motivo obligatorio. Requerimiento legal/auditoría.
- **Transiciones de estado validadas en backend:** La lógica de `VALID_TRANSITIONS` vive en el service, no en el frontend. El frontend no puede saltar estados inválidos aunque lo intente.
- **BOM en CSV exportados:** Se agrega `\uFEFF` al inicio del CSV para que Excel (Windows) abra correctamente los acentos sin configuración extra.
- **Dashboard compara contra período anterior:** El endpoint retorna el período actual Y el anterior para mostrar variación porcentual sin un segundo request.
- **Reportes como descarga directa:** Los endpoints de reportes responden con `Content-Disposition: attachment` para descarga directa desde el browser o Postman, no base64.

### Agregado

- **Módulo Prices:**
  - Entidad `Price` (tipo B2C/B2B, precio en centavos, precios por volumen JSONB, descuento programado JSONB)
  - Entidad `PriceHistory` (historial de cambios con motivo y usuario)
  - `GET  /api/v1/products/:id/prices` — ver precios actuales
  - `POST /api/v1/products/:id/prices` — crear o actualizar precio (upsert)
  - `GET  /api/v1/products/:id/prices/resolve?type=B2C&quantity=50` — precio final aplicando descuentos
  - `GET  /api/v1/products/:id/prices/history` — historial de cambios
  - Resolución de descuentos: primero programado, luego volumen, luego base

- **Módulo Orders:**
  - Entidades `Order`, `OrderItem`, `OrderMessage`
  - Flujo de estados validado: Nuevo→Aceptado→Preparacion→Despachado→Entregado (+ Cancelado desde cualquier estado activo)
  - `GET  /api/v1/orders` — listar con filtros (estado, fecha, búsqueda)
  - `GET  /api/v1/orders/:id` — detalle con items y mensajes
  - `PUT  /api/v1/orders/:id/status` — cambiar estado (valida transición, requiere motivo si cancela)
  - `POST /api/v1/orders/:id/messages` — enviar mensaje al comprador
  - `GET  /api/v1/orders/:id/messages` — historial del chat
  - Mensaje de sistema automático en cada cambio de estado

- **Dashboard:**
  - `GET /api/v1/dashboard/summary?period=today|week|month`
  - KPIs: ingresos totales, cantidad de pedidos, ticket medio
  - Variación porcentual vs período anterior
  - Top 10 productos por revenue
  - Pedidos por estado
  - Alertas de bajo stock (top 5)

- **Reportes:**
  - `GET /api/v1/reports/sales?from=2026-01-01&to=2026-12-31` → descarga CSV de ventas
  - `GET /api/v1/reports/stock` → descarga CSV de stock valorizado
  - CSV con BOM para compatibilidad con Excel

### Pendiente

- Migrations SQL (generar con `npm run migration:generate`)
- MinIO en docker-compose para imágenes en dev
- Tests unitarios de OrdersService (flujo de estados) y PricesService (resolución de descuentos)
- Integración AFIP para validación de CUIT al registrar empresa
- Notificaciones push/email al cambiar estado de pedido

---

## [0.1.0] - 2026-04-09

### Decisiones Tomadas

- **NestJS v11:** Se actualizó el scaffold de NestJS v10 a v11 (versión actual) para compatibilidad con `@nestjs/swagger` v11.
- **MinIO como S3 local:** Para dev se usa MinIO (docker) como reemplazo de AWS S3. El StorageService abstrae la diferencia — en producción se cambia la config sin tocar código.
- **Soft delete en productos:** `DELETE /products/:id` marca `isActive=false` en lugar de borrar la fila. Preserva historial de pedidos referenciando el producto.
- **Stock con depósito "principal" por defecto:** En MVP se trabaja con un único depósito. El modelo ya soporta múltiples (`warehouseId`), listo para expansión en Fase 2.
- **Historial de movimientos de stock:** Toda modificación de stock genera un registro en `stock_movements`. Permite auditoría y reportes de rotación.
- **Null en campos opcionales de invitación:** Al aceptar invitación se setean `inviteToken` e `inviteExpiresAt` a `null` mediante cast TypeScript (TypeORM persiste correctamente como NULL en DB).
- **ConfigModule global:** Toda la configuración se carga desde `.env` vía `@nestjs/config`. Nunca hay valores hardcodeados en código fuente.

### Agregado

- **Módulo Users:**
  - Entidad `Company` (CUIT, razón social, estado de aprobación, zonas de cobertura, datos bancarios)
  - Entidad `CompanyUser` (email, passwordHash, rol, token de invitación)
  - Roles: Admin, Vendedor, Logística, Contabilidad
  - `POST /api/v1/auth/register` — registro de empresa con usuario admin inicial
  - `POST /api/v1/auth/login` — login con JWT (access + refresh token)
  - `POST /api/v1/auth/refresh` — renovar access token
  - `POST /api/v1/companies/:id/users/invite` — invitar usuario por email
  - `POST /api/v1/companies/accept-invite` — aceptar invitación y configurar contraseña
  - JwtStrategy, JwtAuthGuard, RolesGuard
  - Decoradores: `@CurrentUser()`, `@Roles()`

- **Módulo Products:**
  - Entidad `Product` (nombre, SKU, categoría, imágenes[], ficha técnica PDF)
  - Entidad `ProductVariant` (nombre, atributos flexibles JSONB: color, tamaño, presentación)
  - CRUD completo paginado: `GET/POST/PUT/DELETE /api/v1/products`
  - Upload de imágenes (máx 10): `POST /api/v1/products/:id/images`
  - Upload de ficha técnica PDF: `POST /api/v1/products/:id/technical-sheet`
  - Import masivo CSV: `POST /api/v1/products/import`
  - `StorageService` con MinIO (dev) / S3 (prod)

- **Módulo Stock:**
  - Entidad `Stock` (por producto + variante + depósito, cantidad, reservado, alerta)
  - Entidad `StockMovement` (historial: entrada, salida, reserva, liberación, ajuste)
  - `GET /api/v1/stock` — stock actual de todos los productos
  - `GET /api/v1/stock/alerts` — productos con bajo stock
  - `GET /api/v1/stock/:productId` — stock por depósito de un producto
  - `GET /api/v1/stock/:productId/movements` — historial de movimientos
  - `PUT /api/v1/stock/:productId` — actualizar stock con registro de movimiento
  - `POST /api/v1/stock/bulk-update` — actualización masiva JSON
  - `POST /api/v1/stock/bulk-update/csv` — actualización masiva CSV

- **Infraestructura backend:**
  - Node.js v20 LTS instalado via nvm
  - `ConfigModule` con configs por dominio (app, database, jwt, storage)
  - `DatabaseModule` con TypeORM async, migrations habilitadas, sync=false
  - `data-source.ts` para TypeORM CLI
  - `main.ts` con ValidationPipe, Swagger en `/api/docs`, CORS para dev
  - `.env.example` actualizado con todas las variables

### Pendiente

- Migrations SQL de la DB (generar con `npm run migration:generate`)
- Módulo Orders (Fase 1b)
- Módulo Prices (Fase 1b)
- Integración AFIP para validación de CUIT
- MinIO en docker-compose para dev
- Tests unitarios de UsersService y StockService

---

## [0.0.1] - 2026-04-09

### Decisiones Tomadas

- **Estructura del proyecto:** Monorepo con documentacion + scaffold de codigo. Todo centralizado en `~/Documents/ObraYa/`.
- **Enfoque inicial:** Organizar toda la documentacion y arquitectura antes de escribir codigo.
- **Tipo de scaffold:** Docs completos + estructura de carpetas de codigo sin implementacion, para visualizar la arquitectura desde el dia 1.
- **Ubicacion:** `~/Documents/ObraYa/` como carpeta raiz del proyecto.
- **Herramienta de iteracion:** El proyecto esta preparado para trabajar con Claude Code via `CLAUDE.md` en la raiz.

### Agregado

- Estructura de carpetas completa: `docs/`, `packages/`, `infra/`, `tools/`
- Plan tecnico original (`docs/plan-tecnico/`)
- README principal del proyecto
- CLAUDE.md para contexto de Claude Code
- ADR-001: Eleccion de stack tecnologico
- Scaffold de codigo: backend (NestJS), frontend (Next.js), mobile (React Native)
- Specs iniciales del MVP Backoffice

### Pendiente

- Definir identidad visual (logo, paleta, design system)
- Validar modelo con fabricantes ancla
- Detallar API contracts del backoffice
- Schema de base de datos PostgreSQL
- Configuracion de CI/CD (GitHub Actions)

---

## Formato

Cada entrada sigue:
```
## [version] - YYYY-MM-DD
### Decisiones Tomadas
### Agregado / Cambiado / Eliminado
### Pendiente
```
