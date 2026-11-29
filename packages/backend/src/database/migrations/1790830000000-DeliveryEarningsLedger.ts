import { MigrationInterface, QueryRunner } from 'typeorm';

// Ver ADR-029: ganancias y liquidación de repartidores independientes.
export class DeliveryEarningsLedger1790830000000 implements MigrationInterface {
  name = 'DeliveryEarningsLedger1790830000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "delivery_ledger_entry_type_enum" AS ENUM ('earning', 'cash_collected', 'payout', 'cash_deposit', 'adjustment')`,
    );
    await queryRunner.query(`
      CREATE TABLE "delivery_ledger_entries" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "delivery_id" uuid NOT NULL,
        "order_id" uuid,
        "type" "delivery_ledger_entry_type_enum" NOT NULL,
        "amount" bigint NOT NULL,
        "description" character varying(300),
        "reference" character varying(200),
        "created_by" character varying(200),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_delivery_ledger_entries" PRIMARY KEY ("id"),
        CONSTRAINT "FK_delivery_ledger_entries_delivery" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_delivery_ledger_entries_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_delivery_ledger_entries_delivery_created" ON "delivery_ledger_entries" ("delivery_id", "created_at")`,
    );
    // Marcar Entregado dos veces no duplica la ganancia ni el efectivo.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_delivery_ledger_entries_order_type" ON "delivery_ledger_entries" ("order_id", "type") WHERE "order_id" IS NOT NULL`,
    );

    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "delivery_earning_amount" bigint`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "delivery_platform_fee_amount" bigint`);

    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "cuil" character varying(11)`);
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "payout_cbu" character varying(22)`);
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "payout_alias" character varying(20)`);
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "payout_holder_name" character varying(150)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "payout_holder_name"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "payout_alias"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "payout_cbu"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "cuil"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "delivery_platform_fee_amount"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "delivery_earning_amount"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "delivery_ledger_entries"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "delivery_ledger_entry_type_enum"`);
  }
}
