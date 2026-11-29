import { Column, Entity, Index, PrimaryGeneratedColumn, CreateDateColumn } from 'typeorm';
import { DeliveryDocumentType } from '../verification-rules';

// Ver ADR-030: documento de identidad/vehículo de un repartidor. El archivo
// vive en el bucket privado (storageKey), nunca en una URL pública. Uno por
// tipo: subir otro reemplaza al anterior.
@Entity('delivery_documents')
@Index(['deliveryId', 'type'], { unique: true })
export class DeliveryDocument {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'delivery_id', type: 'uuid' })
  deliveryId: string;

  @Column({ type: 'enum', enum: DeliveryDocumentType, enumName: 'delivery_document_type_enum' })
  type: DeliveryDocumentType;

  @Column({ name: 'storage_key', type: 'varchar', length: 300 })
  storageKey: string;

  @Column({ name: 'content_type', type: 'varchar', length: 100 })
  contentType: string;

  @Column({ name: 'size_bytes', type: 'int' })
  sizeBytes: number;

  @Column({ name: 'original_name', type: 'varchar', length: 255, nullable: true })
  originalName: string | null;

  // Solo licencia y seguro (YYYY-MM-DD).
  @Column({ name: 'expires_at', type: 'date', nullable: true })
  expiresAt: string | null;

  @CreateDateColumn({ name: 'uploaded_at', type: 'timestamptz' })
  uploadedAt: Date;
}
