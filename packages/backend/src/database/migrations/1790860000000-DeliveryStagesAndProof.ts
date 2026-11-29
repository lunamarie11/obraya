import { MigrationInterface, QueryRunner } from 'typeorm';

// Ver ADR-032: etapas del viaje, código de entrega, prueba y entrega fallida.
export class DeliveryStagesAndProof1790860000000 implements MigrationInterface {
  name = 'DeliveryStagesAndProof1790860000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "order_delivery_stage_enum" AS ENUM ('assigned', 'picked_up', 'arriving', 'failed', 'returned')`,
    );
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN "delivery_code" character varying(4)`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN "delivery_code_attempts" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN "delivery_stage" "order_delivery_stage_enum"`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN "picked_up_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN "arriving_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN "delivery_proof" jsonb`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN "delivery_failure" jsonb`);

    // Pedidos sin entregar ni cancelar: código nuevo.
    await queryRunner.query(`
      UPDATE "orders"
      SET "delivery_code" = lpad((floor(random() * 10000))::int::text, 4, '0')
      WHERE "status" NOT IN ('Entregado', 'Cancelado')
    `);
    // Los que ya tienen repartidor independiente quedan como "tomados".
    await queryRunner.query(`
      UPDATE "orders" SET "delivery_stage" = 'assigned'
      WHERE "status" = 'Despachado' AND "assigned_delivery_id" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const col of ['delivery_failure', 'delivery_proof', 'arriving_at', 'picked_up_at', 'delivery_stage', 'delivery_code_attempts', 'delivery_code']) {
      await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "${col}"`);
    }
    await queryRunner.query(`DROP TYPE IF EXISTS "order_delivery_stage_enum"`);
  }
}
