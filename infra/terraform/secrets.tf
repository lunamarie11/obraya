# JWT_SECRET / JWT_REFRESH_SECRET: generados por Terraform, nunca pisan los
# valores de dev que ya circularon en el chat (ver checklist seccion 1).
resource "random_password" "jwt_secret" {
  length  = 48
  special = false
}

resource "random_password" "jwt_refresh_secret" {
  length  = 48
  special = false
}

resource "aws_secretsmanager_secret" "jwt_secret" {
  name = "obraya/${var.environment}/jwt-secret"
}

resource "aws_secretsmanager_secret_version" "jwt_secret" {
  secret_id     = aws_secretsmanager_secret.jwt_secret.id
  secret_string = random_password.jwt_secret.result
}

resource "aws_secretsmanager_secret" "jwt_refresh_secret" {
  name = "obraya/${var.environment}/jwt-refresh-secret"
}

resource "aws_secretsmanager_secret_version" "jwt_refresh_secret" {
  secret_id     = aws_secretsmanager_secret.jwt_refresh_secret.id
  secret_string = random_password.jwt_refresh_secret.result
}

# Password de Postgres, que ahora corre como contenedor local en la
# instancia unica (ver ec2.tf / docker-compose.prod.yml), no como RDS.
resource "random_password" "db" {
  length  = 32
  special = false
}

resource "aws_secretsmanager_secret" "db_password" {
  name = "obraya/${var.environment}/db-password"
}

resource "aws_secretsmanager_secret_version" "db_password" {
  secret_id     = aws_secretsmanager_secret.db_password.id
  secret_string = random_password.db.result
}

# Placeholders para credenciales de proveedores externos (Mercado Pago,
# Firebase, Sentry). Terraform solo crea el contenedor del secret con un
# valor dummy -- el valor real se carga aparte con:
#   aws secretsmanager put-secret-value --secret-id <name> --secret-string '<valor real>'
# `ignore_changes` evita que el siguiente `terraform apply` pise ese valor
# real con el placeholder de vuelta.
resource "aws_secretsmanager_secret" "mercadopago_token" {
  name = "obraya/${var.environment}/mercadopago-access-token"
}

resource "aws_secretsmanager_secret_version" "mercadopago_token" {
  secret_id     = aws_secretsmanager_secret.mercadopago_token.id
  secret_string = "CHANGEME"

  lifecycle {
    ignore_changes = [secret_string]
  }
}

resource "aws_secretsmanager_secret" "firebase_service_account" {
  name = "obraya/${var.environment}/firebase-service-account"
}

resource "aws_secretsmanager_secret_version" "firebase_service_account" {
  secret_id     = aws_secretsmanager_secret.firebase_service_account.id
  secret_string = "CHANGEME"

  lifecycle {
    ignore_changes = [secret_string]
  }
}

resource "aws_secretsmanager_secret" "sentry_dsn" {
  name = "obraya/${var.environment}/sentry-dsn"
}

resource "aws_secretsmanager_secret_version" "sentry_dsn" {
  secret_id     = aws_secretsmanager_secret.sentry_dsn.id
  secret_string = "CHANGEME"

  lifecycle {
    ignore_changes = [secret_string]
  }
}

# Access token de AfipSDK (app.afipsdk.com) -- no es un secret de AFIP en si,
# sino de la libreria @afipsdk/afip.js que actua de proxy hacia AFIP (ver
# ADR-010 y afip.service.ts). Sin esto, la emision de facturas falla con 401
# incluso con certificado/CUIT propios correctos.
resource "aws_secretsmanager_secret" "afip_access_token" {
  name = "obraya/${var.environment}/afip-access-token"
}

resource "aws_secretsmanager_secret_version" "afip_access_token" {
  secret_id     = aws_secretsmanager_secret.afip_access_token.id
  secret_string = "CHANGEME"

  lifecycle {
    ignore_changes = [secret_string]
  }
}

# AFIP_CERT_PATH/AFIP_KEY_PATH son archivos (certificado + clave), no un
# string simple -- no entran en este patron de Secrets Manager. Ver
# README.md para como montarlos en la task de ECS.

# ADR-027 / ADR-028 (rev. 19/11): clave de servidor de Google Maps Platform
# (Places API (New) + Directions), restringida por IP al Elastic IP de la
# instancia. El valor real se pega a mano en la consola de Secrets Manager
# (nunca en el repo); el deploy la copia a /opt/obraya/.env.backend.
resource "aws_secretsmanager_secret" "google_maps_server_key" {
  name = "obraya/${var.environment}/google-maps-server-key"
}

resource "aws_secretsmanager_secret_version" "google_maps_server_key" {
  secret_id     = aws_secretsmanager_secret.google_maps_server_key.id
  secret_string = "CHANGEME"

  lifecycle {
    ignore_changes = [secret_string]
  }
}

# ADR-031: claves VAPID de Web Push para avisar pedidos a repartidores.
# Formato: lineas "VAPID_PUBLIC_KEY=..." y "VAPID_PRIVATE_KEY=..." que el
# deploy copia tal cual a .env.backend. Se cargan a mano (no en Terraform)
# para que la clave privada no quede en el state.
resource "aws_secretsmanager_secret" "web_push_vapid" {
  name = "obraya/${var.environment}/web-push-vapid"
}

resource "aws_secretsmanager_secret_version" "web_push_vapid" {
  secret_id     = aws_secretsmanager_secret.web_push_vapid.id
  secret_string = "CHANGEME"

  lifecycle {
    ignore_changes = [secret_string]
  }
}
