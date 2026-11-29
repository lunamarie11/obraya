import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// Ver ADR-033: oferta de un pedido a un repartidor independiente, con tiempo
// para aceptar. Una sola pendiente por pedido (índice único parcial en la
// migración).
export enum DeliveryOfferStatus {
  PENDING = 'pending',
  ACCEPTED = 'accepted',
  REJECTED = 'rejected',
  EXPIRED = 'expired',
  CANCELLED = 'cancelled',
}

@Entity('delivery_offers')
@Index(['orderId', 'status'])
@Index(['deliveryId', 'status'])
export class DeliveryOffer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId: string;

  @Column({ name: 'delivery_id', type: 'uuid' })
  deliveryId: string;

  @Column({ type: 'enum', enum: DeliveryOfferStatus, enumName: 'delivery_offer_status_enum', default: DeliveryOfferStatus.PENDING })
  status: DeliveryOfferStatus;

  // Distancia del repartidor al local al momento de la oferta (si se conocía).
  @Column({ name: 'distance_meters', type: 'int', nullable: true })
  distanceMeters: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt: Date | null;
}
