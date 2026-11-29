import { MigrationInterface, QueryRunner } from 'typeorm';

// Ver ADR-031: avisos de pedidos nuevos a repartidores (Web Push + mail).
export class DeliveryPushAlerts1790850000000 implements MigrationInterface {
  name = 'DeliveryPushAlerts1790850000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "delivery_push_subscriptions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "delivery_id" uuid NOT NULL,
        "endpoint" text NOT NULL,
        "p256dh" character varying(200) NOT NULL,
        "auth" character varying(100) NOT NULL,
        "user_agent" character varying(300),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "last_success_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_delivery_push_subscriptions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_delivery_push_subscriptions_delivery" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_delivery_push_subscriptions_endpoint" ON "delivery_push_subscriptions" ("endpoint")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_delivery_push_subscriptions_delivery" ON "delivery_push_subscriptions" ("delivery_id")`,
    );
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN "last_order_alert_email_at" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "last_order_alert_email_at"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "delivery_push_subscriptions"`);
  }
}
