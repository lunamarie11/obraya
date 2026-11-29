import { MigrationInterface, QueryRunner } from 'typeorm';

// Ver ADR-033: ofertas de pedidos a repartidores (asignación automática).
export class DeliveryOffers1790870000000 implements MigrationInterface {
  name = 'DeliveryOffers1790870000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "delivery_offer_status_enum" AS ENUM ('pending', 'accepted', 'rejected', 'expired', 'cancelled')`,
    );
    await queryRunner.query(`
      CREATE TABLE "delivery_offers" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "order_id" uuid NOT NULL,
        "delivery_id" uuid NOT NULL,
        "status" "delivery_offer_status_enum" NOT NULL DEFAULT 'pending',
        "distance_meters" integer,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "responded_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_delivery_offers" PRIMARY KEY ("id"),
        CONSTRAINT "FK_delivery_offers_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_delivery_offers_delivery" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX "IDX_delivery_offers_order_status" ON "delivery_offers" ("order_id", "status")`);
    await queryRunner.query(`CREATE INDEX "IDX_delivery_offers_delivery_status" ON "delivery_offers" ("delivery_id", "status")`);
    // Una sola oferta pendiente por pedido: dos procesos no pueden ofrecerlo a la vez.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_delivery_offers_one_pending" ON "delivery_offers" ("order_id") WHERE "status" = 'pending'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "delivery_offers"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "delivery_offer_status_enum"`);
  }
}
