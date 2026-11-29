# Architecture Decision Records (ADRs)

Registro de decisiones arquitectonicas del proyecto ObraYa.

| # | Titulo | Estado | Fecha |
|---|--------|--------|-------|
| 001 | Eleccion del Stack Tecnologico | Aceptado | 2026-04-09 |
| 002 | Arquitectura Inicial: Monolito Modular | Aceptado | 2026-04-09 |
| 003 | Endpoint publico de solo lectura para el marketplace del comprador | Aceptado | 2026-07-21 |
| 004 | Historial de "Mis pedidos" del comprador sin entidad Buyer | Aceptado | 2026-08-31 |
| 005 | Scaffold de la app mobile de compradores (Expo Router) | Aceptado | 2026-08-31 |
| 006 | Cuenta de comprador real (entidad Buyer) | Aceptado | 2026-08-31 |
| 007 | Port de Mercado Pago, seguridad de produccion, notificaciones FCM y busqueda Elasticsearch | Aceptado | 2026-09-02 |
| 008 | Reseñas/rating real y home dinámica (Pedí de nuevo, mejor calificados) | Aceptado | 2026-09-03 |
| 009 | Banners dinámicos del home a partir de descuentos programados reales | Aceptado | 2026-09-03 |
| 010 | Integración AFIP: validación de CUIT y facturación electrónica | Aceptado | 2026-09-19 |
| 011 | Email transaccional con AWS SES (invitaciones, notificaciones de pedido) | Aceptado | 2026-09-19 |
| 012 | Configuración logística por zona (costos y tiempos de envío) | Aceptado | 2026-09-23 |
| 013 | Observabilidad mínima — reporte de errores con Sentry | Aceptado | 2026-09-23 |
| 014 | Fail-fast de configuración crítica en producción | Aceptado | 2026-09-23 |
| 015 | Infraestructura de deploy (ECS Fargate, no EKS/ArgoCD por ahora) | Aceptado | 2026-09-29 |
| 016 | Permisos granulares — Logística puede configurar zonas de entrega | Aceptado | 2026-09-29 |
| 017 | Asignación de pedidos a repartidores vía claim atómico | Aceptado | 2026-09-29 |
| 018 | Tracking en vivo de repartidores (polling + Leaflet, sin WebSockets ni Google Maps) | Aceptado | 2026-10-07 |
| 019 | Entidad `Driver` como perfil 1:1 de repartidor (no identidad separada) | Aceptado | 2026-10-18 |
| 020 | Infraestructura de deploy pre-lanzamiento (EC2 single-instance, revisa ADR-015) | Aceptado | 2026-10-25 |
| 021 | Banners publicitarios pagos en el home (mobile y web) | Aceptado | 2026-10-31 |
| 022 | Ruteo de repartidores via deep link a Google Maps (Fase 4d) | Aceptado | 2026-11-16 |
| 023 | Alcance correcto de rate limiting por throttler nombrado | Aceptado | 2026-11-16 |
| 028 | Opciones de envío por zona, asignación por zona y por peso/vehículo | Aceptado | 2026-11-19 |
| 029 | Ganancias y liquidación de repartidores independientes | Aceptado | 2026-11-29 |
| 030 | Verificación de repartidores independientes | Aceptado | 2026-11-29 |
| 031 | Avisos de pedidos nuevos a repartidores (Web Push + mail) | Aceptado | 2026-11-29 |
| 032 | Etapas del viaje, prueba de entrega y entrega fallida | Aceptado | 2026-11-29 |
| 033 | Asignación automática de pedidos por ofertas en cascada | Aceptado | 2026-11-29 |
| 034 | App nativa del repartidor (ObraYa Delivery) | Aceptado | 2026-11-29 |

## Como agregar un ADR

1. Crear archivo `ADR-NNN-titulo-corto.md`
2. Usar el template: Contexto, Decision, Justificacion, Consecuencias, Riesgos
3. Actualizar esta tabla
4. Registrar en `CHANGELOG.md`
