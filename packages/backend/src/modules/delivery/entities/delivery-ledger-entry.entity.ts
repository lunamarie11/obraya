import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

// Ver ADR-029: libro de movimientos del repartidor independiente.
// amount con signo, en centavos de ARS:
//   positivo = ObraYa le debe al repartidor
//   negativo = el repartidor le debe a ObraYa
// El saldo es la suma de todos los movimientos.
export enum DeliveryLedgerEntryType {
  EARNING = 'earning', // + ganancia del envío al entregar
  CASH_COLLECTED = 'cash_collected', // − efectivo cobrado al comprador
  PAYOUT = 'payout', // − ObraYa le transfirió al repartidor
  CASH_DEPOSIT = 'cash_deposit', // + el repartidor depositó el efectivo
  ADJUSTMENT = 'adjustment', // ± corrección manual
}

@Entity('delivery_ledger_entries')
@Index(['deliveryId', 'createdAt'])
export class DeliveryLedgerEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'delivery_id', type: 'uuid' })
  deliveryId: string;

  @Column({ name: 'order_id', type: 'uuid', nullable: true })
  orderId: string | null;

  @Column({ type: 'enum', enum: DeliveryLedgerEntryType, enumName: 'delivery_ledger_entry_type_enum' })
  type: DeliveryLedgerEntryType;

  // bigint: Postgres lo devuelve como string, usar Number() al leer.
  @Column({ type: 'bigint' })
  amount: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  description: string | null;

  // Nº de operación de la transferencia/depósito.
  @Column({ type: 'varchar', length: 200, nullable: true })
  reference: string | null;

  // Email del SuperAdmin que registró el pago/ajuste; null si es automático.
  @Column({ name: 'created_by', type: 'varchar', length: 200, nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
