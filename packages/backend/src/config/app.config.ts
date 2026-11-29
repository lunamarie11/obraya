import { registerAs } from '@nestjs/config';

export const appConfig = registerAs('app', () => ({
  port: parseInt(process.env.PORT || '3000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
}));

export const databaseConfig = registerAs('database', () => ({
  host: process.env.DATABASE_HOST || 'localhost',
  port: parseInt(process.env.DATABASE_PORT || '5432', 10),
  name: process.env.DATABASE_NAME || 'obraya',
  user: process.env.DATABASE_USER || 'user',
  password: process.env.DATABASE_PASSWORD || 'password',
  // Ver ADR-020: Postgres corre como contenedor local en la misma instancia
  // (no RDS), sin SSL configurado. No inferir de NODE_ENV=production (eso
  // asumia el diseno original de ADR-015 con RDS). Opt-in explicito via
  // DATABASE_SSL=true si en el futuro se migra a un Postgres managed.
  ssl: process.env.DATABASE_SSL === 'true',
}));

export const jwtConfig = registerAs('jwt', () => ({
  secret: process.env.JWT_SECRET || 'change-me-in-production',
  expiration: process.env.JWT_EXPIRATION || '7d',
  refreshSecret: process.env.JWT_REFRESH_SECRET || 'change-me-refresh-in-production',
  refreshExpiration: process.env.JWT_REFRESH_EXPIRATION || '30d',
}));

export const storageConfig = registerAs('storage', () => ({
  endpoint: process.env.STORAGE_ENDPOINT || 'localhost',
  port: parseInt(process.env.STORAGE_PORT || '9000', 10),
  useSsl: process.env.STORAGE_USE_SSL === 'true',
  accessKey: process.env.STORAGE_ACCESS_KEY || 'minioadmin',
  secretKey: process.env.STORAGE_SECRET_KEY || 'minioadmin',
  bucket: process.env.STORAGE_BUCKET || 'obraya-dev',
  // S3 real (ver ADR-015): si estan seteados, StorageService usa S3 en vez
  // de MinIO. Sin AWS_ACCESS_KEY_ID/SECRET explicitos: en produccion se
  // espera credenciales via IAM role de la task de ECS Fargate, no env vars.
  s3Bucket: process.env.AWS_S3_BUCKET,
  s3Region: process.env.AWS_S3_REGION,
  cloudfrontDomain: process.env.AWS_CLOUDFRONT_DOMAIN,
  // ADR-030: bucket PRIVADO (sin CDN) para documentos de repartidores.
  s3PrivateBucket: process.env.AWS_S3_PRIVATE_BUCKET,
}));
