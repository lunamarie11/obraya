import { Injectable, Logger, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Client as MinioClient } from 'minio';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

// Ver ADR-030: almacenamiento PRIVADO para documentos de identidad de
// repartidores. Nunca devuelve URLs públicas: el backend lee el archivo y se
// lo pasa a un SuperAdmin.
// - Producción: S3 en un bucket propio (AWS_S3_PRIVATE_BUCKET), separado del
//   de imágenes de productos, que se sirve entero por CloudFront.
// - Desarrollo: bucket privado de MinIO (<STORAGE_BUCKET>-private).
// Si hay S3 configurado pero falta el bucket privado, falla: jamás cae al
// bucket público.
@Injectable()
export class PrivateStorageService implements OnModuleInit {
  private readonly logger = new Logger(PrivateStorageService.name);
  private mode: 's3' | 'minio' | 'disabled' = 'disabled';
  private s3?: S3Client;
  private minio?: MinioClient;
  private bucket = '';

  constructor(private readonly config: ConfigService) {}

  async onModuleInit() {
    const region = this.config.get<string>('storage.s3Region');
    const publicBucket = this.config.get<string>('storage.s3Bucket');
    const privateBucket = this.config.get<string>('storage.s3PrivateBucket');

    if (privateBucket && region) {
      this.mode = 's3';
      this.bucket = privateBucket;
      this.s3 = new S3Client({ region });
      this.logger.log(`Documentos privados en S3 (bucket '${privateBucket}')`);
      return;
    }
    if (publicBucket) {
      // Producción sin bucket privado: deshabilitado a propósito.
      this.logger.error('Falta AWS_S3_PRIVATE_BUCKET: la carga de documentos de repartidores queda deshabilitada');
      return;
    }

    this.mode = 'minio';
    this.bucket = `${this.config.get<string>('storage.bucket') ?? 'obraya-dev'}-private`;
    this.minio = new MinioClient({
      endPoint: this.config.get<string>('storage.endpoint') ?? 'localhost',
      port: this.config.get<number>('storage.port') ?? 9000,
      useSSL: this.config.get<boolean>('storage.useSsl') ?? false,
      accessKey: this.config.get<string>('storage.accessKey') ?? 'minioadmin',
      secretKey: this.config.get<string>('storage.secretKey') ?? 'minioadmin',
    });
    try {
      if (!(await this.minio.bucketExists(this.bucket))) {
        await this.minio.makeBucket(this.bucket, 'us-east-1');
      }
    } catch (err) {
      this.logger.warn(`MinIO no disponible para documentos privados: ${(err as Error).message}`);
    }
  }

  isEnabled(): boolean {
    return this.mode !== 'disabled';
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    this.ensureEnabled();
    if (this.mode === 's3') {
      await this.s3!.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentLength: body.length,
          ContentType: contentType,
          ServerSideEncryption: 'AES256',
        }),
      );
      return;
    }
    await this.minio!.putObject(this.bucket, key, body, body.length, { 'Content-Type': contentType });
  }

  async get(key: string): Promise<Buffer> {
    this.ensureEnabled();
    if (this.mode === 's3') {
      const res = await this.s3!.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      const bytes = await res.Body!.transformToByteArray();
      return Buffer.from(bytes);
    }
    const stream = await this.minio!.getObject(this.bucket, key);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    return Buffer.concat(chunks);
  }

  async delete(key: string): Promise<void> {
    if (!this.isEnabled()) return;
    try {
      if (this.mode === 's3') {
        await this.s3!.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
      } else {
        await this.minio!.removeObject(this.bucket, key);
      }
    } catch (err) {
      this.logger.warn(`No se pudo borrar ${key}: ${(err as Error).message}`);
    }
  }

  private ensureEnabled() {
    if (!this.isEnabled()) {
      throw new ServiceUnavailableException('La carga de documentos no está disponible en este momento');
    }
  }
}
