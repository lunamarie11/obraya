import { MigrationInterface, QueryRunner } from 'typeorm';

// Ver ADR-034: token de push de la app nativa del repartidor (Expo Push).
export class DeliveryExpoPushToken1790880000000 implements MigrationInterface {
  name = 'DeliveryExpoPushToken1790880000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN "expo_push_token" character varying(200)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "expo_push_token"`);
  }
}
