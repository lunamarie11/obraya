# ADR-033: Asignación automática de pedidos por ofertas en cascada

**Estado:** Aceptado
**Fecha:** 2026-11-29
**Decidido por:** Fundadores ObraYa (gap #8 del relevamiento de última milla del 28/11)

## Contexto

Hasta ahora un pedido disponible se le avisaba a todos los repartidores
elegibles a la vez y lo tomaba el primero que reclamaba (ADR-017/031). Eso
premia al que mira el celular más seguido, no al que está más cerca, y con
muchos repartidores genera carreras y frustración. Rappi y PedidosYa le
ofrecen el pedido a un repartidor por vez, con unos segundos para aceptar,
y si no acepta pasa al siguiente.

Además, la web del repartidor no informaba su ubicación (el endpoint de
ADR-027 existía pero nadie lo llamaba), así que no había forma de saber
quién estaba más cerca.

## Decisión

### 1. Ubicación del repartidor conectado

Mientras está **conectado** y con ObraYa Delivery abierta, la web informa su
posición cada ~30 segundos (`PUT /delivery-orders/location`, tabla
`delivery_locations`). Se considera "fresca" si tiene menos de 10 minutos.

### 2. Ofertas en cascada

Cuando un pedido queda disponible para repartidores independientes
(despacho, liberación o volver a despachar), en vez de avisar a todos:

1. Se arma la lista de elegibles con el mismo filtro de siempre (conectado,
   verificado, zona, vehículo; ADR-028/030/031).
2. Se ordena:
   - primero los que tienen ubicación fresca (tienen la app abierta), del
     más cercano al más lejano **al local del comercio** (origen de
     `shipping_config`, ADR-028);
   - después los que tienen avisos push activos;
   - a igualdad, el que hace más tiempo que no recibe un pedido.
3. Se le ofrece al primero (`delivery_offers`): push "Te ofrecemos un pedido
   · Ganás $X · 60 s para aceptar" y una tarjeta con cuenta regresiva en la
   app. Mientras la oferta está vigente, el pedido no aparece en la lista de
   los demás ni lo pueden reclamar.
4. Si acepta, el pedido es suyo (mismo reclamo atómico de ADR-017). Si
   rechaza o vence el tiempo, se le ofrece al siguiente.
5. Después de **5 ofertas** sin éxito, o si no hay nadie para ofrecerle, el
   pedido pasa al modo anterior: visible para todos los elegibles y aviso a
   todos (ADR-031).

Un mismo pedido no se le vuelve a ofrecer a quien ya lo rechazó, lo dejó
vencer o lo soltó.

### 3. Vencimientos

Un temporizador del backend revisa cada 5 segundos las ofertas vencidas y
pasa al siguiente. Producción es una sola instancia (ADR-020); si se pasa a
varias, esto va a una cola (Bull, ADR-001). Las transiciones de la oferta
son `UPDATE` condicionales (`status = 'pending'`), así que una aceptación
justo al vencer no puede pisarse con el vencimiento.

### 4. Configuración

- `AUTO_ASSIGN_ENABLED` (default `true`): con `false` vuelve al modo
  "avisar a todos".
- `AUTO_ASSIGN_OFFER_SECONDS` (default `60`): tiempo para aceptar.
- `AUTO_ASSIGN_MAX_OFFERS` (default `5`).

## Consecuencias

- El repartidor más cercano y con la app abierta tiene prioridad real.
- Si el comercio no configuró la dirección de su local con Google, no hay
  distancia: se ordena por app abierta, push y tiempo sin pedidos.
- Rechazar ofertas no tiene penalidad por ahora (Rappi baja la prioridad de
  quien rechaza mucho); queda como mejora.

## Fuera de alcance

- **App nativa del repartidor** (GPS con la app cerrada y avisos confiables
  en iPhone sin instalarla). Requiere cuentas de Apple Developer y Google
  Play a nombre de ObraYa; se evalúa aparte. Mientras tanto, la web
  instalable (ADR-031) cubre el caso con la app abierta.
- Agrupar varios pedidos en un mismo viaje.
