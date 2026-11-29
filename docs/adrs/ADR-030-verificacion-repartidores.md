# ADR-030: Verificación de repartidores independientes

**Estado:** Aceptado
**Fecha:** 2026-11-29
**Decidido por:** Fundadores ObraYa (gap #3 del relevamiento de última milla del 28/11)

## Contexto

El registro de repartidores independientes (ADR-026) es público y la cuenta
queda activa al instante: cualquiera con un email podía tomar pedidos,
cobrar efectivo (ADR-029) y entrar a la obra del comprador. No se pedía
identidad, licencia ni seguro. Rappi y PedidosYa no dejan repartir sin esa
validación y, para ObraYa como intermediario, es un riesgo legal y de
seguridad.

## Decisión

### 1. Estado de verificación

`deliveries.verification_status`:

| Estado | Significa | Puede tomar pedidos |
|---|---|---|
| `pending` | Todavía no mandó la documentación completa | No |
| `in_review` | La mandó, ObraYa la está revisando | No |
| `approved` | Aprobado por un SuperAdmin | Sí |
| `rejected` | Rechazado, con motivo; puede corregir y volver a mandar | No |

Los repartidores que ya existían quedan en `pending`. El bloqueo está en el
servidor: el listado de pedidos disponibles devuelve vacío y el reclamo da
403 si no está aprobado. Los pedidos que ya tenía tomados los puede
terminar.

### 2. Qué se pide

- **Todos:** fecha de nacimiento (18 años o más), CUIL, DNI frente, DNI
  dorso y una selfie sosteniendo el DNI.
- **Con vehículo a motor** (moto, auto, camioneta, camión): además,
  licencia de conducir y seguro del vehículo, cada uno con su fecha de
  vencimiento.
- Si la licencia o el seguro **vencen**, el repartidor deja de ver y tomar
  pedidos automáticamente (sin volver a revisión) hasta que suba el nuevo.
  Reemplazar un documento de un repartidor aprobado lo vuelve a `in_review`.

Archivos: JPG, PNG, WEBP o PDF, hasta 8 MB. El tipo se valida por el
contenido del archivo (firma), no solo por el nombre.

### 3. Dónde se guardan

Bucket S3 **privado y separado** del de imágenes de productos (ese se sirve
entero por CloudFront y todo lo que esté ahí es público):
`obraya-private-docs-<env>`, con acceso público bloqueado, cifrado y
versionado (`infra/terraform/private_docs.tf`). En desarrollo, un bucket
privado de MinIO (`<STORAGE_BUCKET>-private`). Si en producción no está
configurado (`AWS_S3_PRIVATE_BUCKET`), la subida falla: **nunca** cae al
bucket público.

Los archivos no tienen URL pública: el backend los devuelve solo al SuperAdmin
(`GET /admin/deliveries/:id/documents/:docId/file`), y deja registrado en el
log quién vio qué documento.

### 4. Flujo

1. El repartidor carga los datos y documentos en `/delivery/verification` y
   la manda a revisión (solo se puede con todo completo).
2. ObraYa recibe un mail (`ADMIN_NOTIFICATION_EMAIL`) y revisa en
   `/superadmin/deliveries`.
3. Aprueba o rechaza con motivo; el repartidor recibe un mail en ambos casos.

## Consecuencias

- Los repartidores actuales tienen que completar la verificación antes de
  seguir tomando pedidos.
- Requiere `terraform apply` del bucket nuevo y `AWS_S3_PRIVATE_BUCKET` en
  el backend (el deploy lo sincroniza).
- Datos personales sensibles (Ley 25.326): solo los ve un SuperAdmin, viajan
  y se guardan cifrados. La política de privacidad tiene que mencionar este
  tratamiento.

## Riesgos y pendientes

- **Revisión manual:** no se valida el DNI contra RENAPER ni antecedentes
  penales. Es el siguiente paso si el volumen lo justifica (servicios de
  validación de identidad pagos).
- **Retención:** los documentos se guardan mientras exista la cuenta. Falta
  definir cuánto tiempo conservarlos después de una baja.
