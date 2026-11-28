# ADR-028: Opciones de envío por zona, asignación por zona y por peso/vehículo

**Estado:** Aceptado (revisado 2026-11-19, ver al final)
**Fecha:** 2026-11-19
**Decidido por:** Fundadores ObraYa (bugs #11 y #12 de QA del 18/11/2026)

## Contexto

QA del 18/11 (pedido de prueba OBY-MWMAPBFK-M43 de Certezza) mostró que:

- Cada zona de entrega (`Company.deliveryZones`, ADR-012) tenía **un solo**
  `fleetType` (propia, tercerizada o retiro). El comercio quiere ofrecer
  varias a la vez y que el comprador elija.
- El `fleetType` **no se usaba para nada**: el pedido no lo guardaba y todo
  pedido Despachado aparecía tanto a los repartidores internos (ADR-017)
  como a **todos** los delivery independientes del marketplace (ADR-026),
  incluso los de retiro en el local.
- Los delivery independientes no tenían zona: veían pedidos de toda la
  ciudad.
- No había noción de tamaño: un repartidor en bicicleta podía tomar 3
  bolsas de cemento.
- Se podía guardar una zona sin códigos postales (la zona "Almagro" de
  Certezza), que nunca matchea y deja el pedido sin envío.
- La factura AFIP (ADR-010) se emitía pero no se mostraba en ningún lado, y
  al comprar no había comprobante.

## Decisión

### 1. Zona = códigos postales + opciones de envío

`DeliveryZone` pasa de `{ fleetType, shippingCost, promisedHours }` a
`{ options: DeliveryOption[] }`, donde cada opción tiene `type`
(`propia` | `tercerizada` | `retiro_local`), `shippingCost`, `promisedHours`
y, para retiro, `pickupAddress` y `pickupHours`. El retiro es **por zona**
(decisión de negocio: el comercio decide en qué zonas ofrece retiro).
Zona sin códigos postales o sin opciones → 400 al guardar. Las zonas con la
forma vieja se migran a una sola opción (migración + `normalizeDeliveryZone`
en lectura, por si queda algún dato viejo).

### 2. El pedido guarda la opción elegida

`orders.fleet_type`, `orders.pickup_info` (snapshot de dirección/horario de
retiro) y `orders.total_weight_kg` / `orders.weight_incomplete`. En el
checkout el comprador elige la opción; el servidor la valida contra la zona
de su código postal y toma costo/tiempo de ahí (nunca del cliente, igual que
ADR-012). Si la zona tiene una sola opción y no se manda ninguna, se usa
esa. Pedidos anteriores (`fleet_type` NULL) se tratan como `tercerizada`,
que es como se comportaban.

### 3. Peso del pedido y capacidad por vehículo

- `products.weight_kg` (por unidad, opcional; también por importador con la
  columna "Peso (kg)").
- Peso del pedido = Σ peso × cantidad. Si algún producto no tiene peso,
  `weight_incomplete = true` y el pedido se trata como **grande**.
- Capacidad por vehículo (`VEHICLE_CAPACITY_KG`, `logistics/vehicle-capacity.ts`):
  A pie 5 kg · Bicicleta 10 · Moto 25 · Auto 150 · Camioneta 800 ·
  Camión (nuevo valor del enum) sin límite.
- Un vehículo puede llevar el pedido si `capacidad >= peso` y, si el peso es
  incompleto, `capacidad >= 150` (auto o más grande).
- Repartidor interno sin vehículo cargado: puede tomar cualquier pedido (es
  flota de la empresa, decide el comercio).

### 4. Quién ve cada pedido Despachado

| `fleet_type` | Repartidores internos (ADR-017) | Delivery independientes (ADR-026) |
|---|---|---|
| `propia` | Sí, filtrado por vehículo | No |
| `tercerizada` / NULL | Sí (respaldo si ningún independiente puede), filtrado por vehículo | Solo si el código postal del pedido está en sus zonas y su vehículo puede llevarlo |
| `retiro_local` | No | No |

Los delivery independientes eligen sus zonas (`deliveries.zip_codes`)
entre las que tienen configuradas los comercios activos
(`GET /public/delivery-areas`). Sin zonas no ven pedidos. El claim valida lo
mismo que el listado (no alcanza con esconderlo en la UI). Si un pedido
tercerizado no tiene ningún independiente que pueda tomarlo, el detalle del
pedido en el backoffice muestra un aviso para que lo lleve la flota propia.

### 5. Comprobante

- Al crear el pedido se manda al comprador un **comprobante de compra** por
  mail (detalle, pago, vendedor, entrega/retiro).
- Los datos de la factura AFIP (tipo, número, CAE) se muestran en "Mis
  pedidos" y van en el mail de Despachado. El PDF oficial queda para otra
  etapa.
- Retiro: el mail de Despachado dice "Listo para retirar" con dirección y
  horario.

## Consecuencias

- Los delivery independientes ya registrados no ven pedidos hasta que
  elijan sus zonas (la app se los pide).
- Los productos sin peso se tratan como grandes: el backoffice avisa cuáles
  faltan para no limitar de más a los repartidores chicos.
- Los estados no cambian: para retiro, "Despachado" se muestra al comprador
  como "Listo para retirar".

## Riesgos

- Capacidades aproximadas, configurables solo por código por ahora.
- Match por código postal exacto (misma limitación que ADR-012).

## Revisión 19/11/2026: ubicación con Google en vez de códigos postales

**Contexto de la revisión.** Matchear por código postal exacto (riesgo
listado abajo) resultó frágil: el comprador no siempre sabe su CP, un mismo
barrio tiene varios y el comercio tenía que cargarlos a mano. Se pasó a
ubicar todo con Google Places API (New).

**Decisión.**

- **Buscador de direcciones** (`modules/geo`, `GooglePlacesService`): el
  frontend nunca habla con Google; usa el proxy público `/public/places`
  (`status`, `autocomplete`, `:placeId`), con límite de 60 req/min por IP.
  La llamada a Google se hace con `GOOGLE_MAPS_SERVER_API_KEY`, así las
  coordenadas que definen el costo de envío las pone Google y no el cliente.
- **Configuración de envíos del comercio** (`companies.shipping_config`,
  `PUT /companies/:id/shipping-config`): dirección del local + "anillos" de
  distancia (hasta X km, con flota propia y/o tercerizada, costo y tiempo
  cada una) + retiro en el local, opcionalmente limitado a ciertos barrios.
  Distancia en línea recta desde el local.
- **Resolución** (`orders/shipping-resolver.ts`, única fuente de verdad para
  la cotización y para `OrdersService.create`): si el comercio tiene
  `shipping_config` con origen, gana el anillo más chico que cubre la
  dirección (+ retiro si corresponde); si no, se usan las zonas por código
  postal de arriba, que quedan como respaldo hasta que el comercio
  reconfigure.
- **Pedido**: guarda `orders.delivery_geo` (placeId, lat/lng, barrios,
  provincia, CP y distancia). Si el comprador escribe la dirección a mano, el
  servidor la geocodifica con Text Search.
- **Delivery independientes**: eligen **barrios** de Google
  (`deliveries.areas`, `PUT /delivery-profile/zones` con `areaPlaceIds`).
  Un pedido es de su zona si alguno de los barrios de `delivery_geo`
  coincide (sin tildes/mayúsculas y misma provincia). Los `zip_codes` de
  antes siguen valiendo como respaldo. `GET /public/delivery-areas` se
  eliminó.
- **Si Google falla** (clave sin permiso, cuota, caída): todo es
  best-effort. `GooglePlacesService` se marca no disponible 5 minutos ante un
  401/403/429/5xx (sin seguir gastando requests), `/public/places/status`
  pasa a `enabled:false`, la cotización y el pedido usan las zonas por CP, y
  el checkout pide el código postal siempre que la dirección no venga del
  buscador.

**Consecuencias de la revisión.**

- **Requisito operativo:** la clave del servidor tiene que tener habilitada
  la **Places API (New)** (`places.googleapis.com`) en el proyecto de Google
  Cloud y permitida en sus restricciones de API. Sin eso, los comercios no
  pueden configurar envíos por distancia ni los repartidores elegir barrios
  (siguen funcionando las zonas por CP existentes).
- Costo: Autocomplete por sesión + Place Details por dirección elegida; se
  cachea 24 h en memoria (5.000 entradas) por placeId/texto.
- Distancia en línea recta, no por calle: puede subestimar en zonas con
  ríos/autopistas. Aceptable para el lanzamiento en AMBA.
