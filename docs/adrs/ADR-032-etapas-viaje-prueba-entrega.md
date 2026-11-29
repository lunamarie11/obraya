# ADR-032: Etapas del viaje, prueba de entrega y entrega fallida

**Estado:** Aceptado
**Fecha:** 2026-11-29
**Decidido por:** Fundadores ObraYa (gaps #4, #5 y #6 del relevamiento de última milla del 28/11)

## Contexto

Para el repartidor independiente (ADR-026) el pedido pasaba de "Despachado"
a "Entregado" con un solo botón:

- Ni el comprador ni el comercio sabían si el repartidor ya había retirado
  el pedido o si estaba por llegar.
- Para marcar "Entregado" alcanzaba con que el pedido fuera suyo: no había
  ninguna prueba de que el comprador lo recibió (y con pagos en efectivo,
  ADR-029, eso es plata).
- No había forma de registrar que no se pudo entregar.
- El comercio podía marcar "Entregado" un pedido de un repartidor
  independiente, salteando todo eso, y el repartidor no cobraba (la ganancia
  se registra cuando él entrega).

Restricción: al pasar a **Despachado** se emite la factura AFIP y se
descuenta el stock (ADR-010). Por eso un pedido despachado no se cancela
desde el sistema: haría falta una nota de crédito y reingresar el stock.

## Decisión

### 1. Etapas del viaje

El estado del pedido no cambia (sigue en Despachado hasta Entregado, así
facturación, stock, mails y reportes siguen igual). Se agrega
`orders.delivery_stage`, solo para pedidos con repartidor independiente:

| Etapa | Cuándo | Lo marca |
|---|---|---|
| `assigned` | Toma el pedido | Automático al reclamar |
| `picked_up` | Lo retiró del local, va en camino | Repartidor ("Retiré el pedido") |
| `arriving` | Está por llegar | Repartidor ("Estoy llegando") |
| `failed` | No se pudo entregar | Repartidor, con motivo |
| `returned` | La mercadería volvió al local | Repartidor o comercio |

- Solo puede soltar el pedido antes de retirarlo. Después, si no puede
  entregarlo, tiene que marcarlo como fallido y devolverlo.
- El comprador recibe un push cuando el pedido sale del local y cuando el
  repartidor está llegando; el comercio ve cada etapa con su hora.

### 2. Prueba de entrega: código de 4 dígitos

- Cada pedido tiene un `delivery_code` (4 dígitos al azar). Lo ve **solo el
  comprador** (y el comercio, por si el comprador llama): en "Mis pedidos"
  y en el mail de despacho. El repartidor nunca lo recibe.
- Para marcar Entregado, el repartidor tiene que ingresar el código que le
  dicta el comprador. Máximo 5 intentos fallidos por pedido (para que no se
  pueda adivinar); después solo queda la entrega con foto.
- **Sin código** (el comprador no está y lo deja con alguien, o no lo
  encuentra): foto de la entrega + nota obligatoria ("lo recibió Juan en
  portería"). Queda marcada como entregada con foto, el comercio y ObraYa la
  ven y pueden revisarla.
- Si el navegador lo permite, se guarda la ubicación del repartidor al
  entregar y la distancia a la dirección de entrega, como dato para revisar
  reclamos (no bloquea: el GPS del celular puede fallar).
- Las fotos van al bucket privado de ADR-030; las ve el comercio del pedido
  y SuperAdmin, a través del backend.

### 3. Entrega fallida

- Motivos: comprador ausente, dirección incorrecta, el comprador rechazó la
  mercadería, acceso imposible o inseguro, otro. Nota obligatoria si es
  "otro", foto opcional.
- No se cobra efectivo ni se registra ganancia. Si corresponde compensar al
  repartidor, ObraYa usa un ajuste manual del libro (ADR-029).
- El repartidor marca "Lo devolví al local" (o el comercio "Recibí la
  devolución"). Con la mercadería en el local, el comercio puede **volver a
  despachar**: el pedido queda libre para otro repartidor (mismo código) y
  se avisa a los repartidores de la zona (ADR-031). Cancelar un pedido
  despachado sigue sin hacerse desde el sistema (nota de crédito AFIP).

### 4. El comercio no marca Entregado los pedidos de repartidores independientes

Si el pedido tiene un repartidor independiente asignado, solo él puede
cerrarlo (con código o foto). Para la flota propia del comercio no cambia
nada en esta etapa.

## Consecuencias

- Migración con columnas nuevas en `orders`; los pedidos ya creados sin
  entregar reciben un código.
- El repartidor necesita al comprador (o a alguien que reciba) para cerrar
  la entrega, igual que en Rappi/PedidosYa.

## Pendientes

- Nota de crédito AFIP y reingreso de stock para cancelar un pedido
  despachado.
- Mismas etapas y código para la flota propia del comercio.
- Pago parcial al repartidor en entregas fallidas por causa del comprador.
