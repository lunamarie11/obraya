# Ver ADR-030: documentos de identidad de repartidores (DNI, selfie,
# licencia, seguro). Bucket SEPARADO del de imagenes de productos: ese se
# sirve entero por CloudFront, asi que todo lo que este ahi es publico.
# Este no tiene CDN ni policy de lectura: solo el backend (IAM role de la
# instancia) lee y escribe, y le devuelve los archivos a un SuperAdmin.
resource "aws_s3_bucket" "private_docs" {
  bucket = "obraya-private-docs-${var.environment}"
}

resource "aws_s3_bucket_versioning" "private_docs" {
  bucket = aws_s3_bucket.private_docs.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "private_docs" {
  bucket = aws_s3_bucket.private_docs.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "private_docs" {
  bucket                  = aws_s3_bucket.private_docs.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "private_docs" {
  bucket = aws_s3_bucket.private_docs.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

# Las versiones viejas (documentos reemplazados) se borran a los 90 dias.
resource "aws_s3_bucket_lifecycle_configuration" "private_docs" {
  bucket = aws_s3_bucket.private_docs.id
  rule {
    id     = "expire-replaced-documents"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 90
    }
  }
}
