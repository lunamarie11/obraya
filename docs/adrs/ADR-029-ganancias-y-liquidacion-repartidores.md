# ADR-029: Ganancias y liquidación de repartidores independientes

**Estado:** Aceptado
**Fecha:** 2026-11-29
**Decidido por:** Fundadores ObraYa (gap #1 del relevamiento de última milla del 28/11)

## Contexto

Los repartidores independientes (`Delivery`, ADR-026) toman pedidos
tercerizados (ADR-028), pero no había ningún registro de cuánto ganan ni
cuándo se les paga:

- El costo de envío del pedido se sumaba al neto del comercio
  (`netAmountToCompany = total − comisión`), aunque lo llevara un
  repartidor de ObraYa.
- Si el comprador pagaba en efectivo, el repartidor se quedaba con la plata
  y no quedaba registrado.
- No había datos bancarios del repartidor ni forma de registrar un pago.

Cómo circula la plata hoy, según el medio de pago:

| Medio | Quién recibe el dinero del comprador |
|---|---|
| Mercado Pago | ObraYa (Checkout Pro en la cuenta de la plataforma) |
| Transferencia | El comercio (datos por chat) |
| Efectivo | Quien entrega: flota propia → comercio; repartidor independiente → el repartidor |

## Decisión

### 1. Libro de movimientos por repartidor

Tabla `delivery_ledger_entries` (como la "billetera" de Rappi/PedidosYa).
Cada movimiento tiene un monto **con signo**, en centavos:
**positivo = ObraYa le debe al repartidor; negativo = el repartidor le debe
a ObraYa**. El saldo es la suma.

| Tipo | Cuándo | Monto |
|---|---|---|
| `earning` | El repartidor marca Entregado | + ganancia del envío |
| `cash_collected` | Ídem, si el pedido era en efectivo | − total cobrado al comprador |
| `payout` | ObraYa le transfiere al repartidor (lo registra un SuperAdmin) | − lo pagado |
| `cash_deposit` | El repartidor le deposita a ObraYa el efectivo (SuperAdmin) | + lo depositado |
| `adjustment` | Corrección manual con motivo (SuperAdmin) | ± |

`earning` y `cash_collected` son únicos por pedido (índice único
`order_id + type`), así marcar Entregado dos veces no duplica.

### 2. Ganancia por pedido

- `ganancia = costo de envío − comisión de ObraYa sobre el envío`.
- La comisión es `DELIVERY_PLATFORM_FEE_PERCENT` (env, **default 0**: el
  repartidor se lleva el envío entero). Se guarda una foto en el pedido
  (`orders.delivery_earning_amount`, `orders.delivery_platform_fee_amount`)
  para que un cambio futuro del porcentaje no afecte pedidos ya entregados.
- Solo aplica a pedidos que entrega un **repartidor independiente**
  (`assignedDeliveryId`). Si un pedido tercerizado lo termina llevando la
  flota propia (respaldo de ADR-028), el envío sigue siendo del comercio.
- El repartidor ve cuánto gana y cuánto efectivo tiene que cobrar **antes**
  de tomar el pedido.

### 3. Neto del comercio

Cuando un repartidor independiente entrega el pedido, el envío completo
deja de ser del comercio:
`netAmountToCompany = total − comisión − fee MP − costo de envío`. Se
ajusta al marcar Entregado y el webhook de Mercado Pago usa la misma
fórmula (por si el pago se acredita después).

### 4. Liquidación

ObraYa paga a los repartidores por **transferencia manual** (CBU o alias que
el repartidor carga en su perfil, con CUIL y titular). En
`/superadmin/deliveries` se ve el saldo de cada repartidor y se registra el
pago o el depósito de efectivo con su referencia. No se permite pagar más
que el saldo a favor ni registrar un depósito mayor que lo adeudado.

## Consecuencias

- El repartidor tiene "Mis ganancias": saldo, movimientos y datos de cobro.
- Si un comercio ofrece envío tercerizado con costo 0, el repartidor gana 0
  por ese pedido (se le muestra antes de tomarlo). Un mínimo garantizado
  por pedido queda como decisión de negocio pendiente.
- La liquidación a **comercios** (lo que ObraYa le debe por pagos con
  Mercado Pago, o lo que el comercio le debe por transferencias) sigue sin
  modelarse: `netAmountToCompany` es el dato, no hay libro ni pagos.

## Riesgos

- **Medio:** el efectivo en manos del repartidor depende de que deposite.
  No hay límite de deuda que le impida tomar más pedidos en efectivo
  (siguiente paso posible: bloquear pedidos en efectivo con deuda mayor a X).
- **Bajo:** pagos manuales, sujetos a error humano. Cada pago queda con
  autor, fecha y referencia.
