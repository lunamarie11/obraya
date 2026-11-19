import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';
import { Company } from '../../users/entities/company.entity';
import { ProductVariant } from './product-variant.entity';

@Entity('products')
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id' })
  companyId: string;

  @ManyToOne(() => Company)
  @JoinColumn({ name: 'company_id' })
  company: Company;

  @Column({ length: 200 })
  name: string;

  @Column({ nullable: true, length: 50 })
  sku: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ nullable: true, length: 100 })
  category: string;

  @Column({ nullable: true, length: 100 })
  subcategory: string;

  @Column({ nullable: true, length: 100 })
  brand: string;

  // URLs de imágenes en S3/MinIO (máx 10 según spec)
  @Column({ type: 'jsonb', nullable: true })
  images: string[];

  // URL de ficha técnica PDF
  @Column({ name: 'technical_sheet_url', nullable: true, length: 500 })
  technicalSheetUrl: string;

  // Unidad de medida (m2, m3, kg, unidad, etc.)
  // Peso por unidad en kg (ADR-028): define qué vehículos pueden llevar el
  // pedido. Null = sin cargar (el pedido se trata como grande).
  @Column({ name: 'weight_kg', type: 'numeric', precision: 10, scale: 3, nullable: true, transformer: { to: (v?: number | null) => v, from: (v?: string | null) => (v == null ? null : Number(v)) } })
  weightKg: number | null;

  @Column({ name: 'unit_of_measure', nullable: true, length: 30 })
  unitOfMeasure: string;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @OneToMany(() => ProductVariant, (variant) => variant.product, {
    cascade: true,
  })
  variants: ProductVariant[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
