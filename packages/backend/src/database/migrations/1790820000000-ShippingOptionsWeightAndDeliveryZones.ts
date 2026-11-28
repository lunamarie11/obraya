import { MigrationInterface, QueryRunner } from 'typeorm';

// Ver ADR-028: opciones de envío, peso del pedido, vehículo Camión, zonas de
// trabajo de los delivery y configuración de envíos con Google.
export class ShippingOptionsWeightAndDeliveryZones1790820000000 implements MigrationInterface {
  name = 'ShippingOptionsWeightAndDeliveryZones1790820000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Vehículo nuevo. PG16 permite ADD VALUE dentro de la transacción de la
    // migración (no se usa el valor nuevo en esta misma transacción).
    await queryRunner.query(`ALTER TYPE "drivers_vehicle_type_enum" ADD VALUE IF NOT EXISTS 'Camion'`);
    await queryRunner.query(`ALTER TYPE "deliveries_vehicle_type_enum" ADD VALUE IF NOT EXISTS 'Camion'`);

    await queryRunner.query(`ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "weight_kg" numeric(10,3)`);

    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "fleet_type" varchar(20)`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "pickup_info" jsonb`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "total_weight_kg" numeric(12,3)`);
    await queryRunner.query(
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "weight_incomplete" boolean NOT NULL DEFAULT false`,
    );

    await queryRunner.query(
      `ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "zip_codes" jsonb NOT NULL DEFAULT '[]'::jsonb`,
    );

    // Rev. 19/11: envíos con Google (local + distancia + barrios).
    await queryRunner.query(`ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "shipping_config" jsonb`);
    await queryRunner.query(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "delivery_geo" jsonb`);
    await queryRunner.query(
      `ALTER TABLE "deliveries" ADD COLUMN IF NOT EXISTS "areas" jsonb NOT NULL DEFAULT '[]'::jsonb`,
    );

    // Zonas con la forma vieja { fleetType, shippingCost, promisedHours } →
    // { options: [{ type, shippingCost, promisedHours }] }. Las que ya tienen
    // "options" quedan igual.
    await queryRunner.query(`
      UPDATE "companies" c
      SET "delivery_zones" = (
        SELECT jsonb_agg(
          CASE
            WHEN z ? 'options' THEN z
            ELSE (z - 'fleetType' - 'shippingCost' - 'promisedHours') || jsonb_build_object(
              'options',
              CASE
                WHEN z ? 'fleetType' THEN jsonb_build_array(jsonb_build_object(
                  'type', z->'fleetType',
                  'shippingCost', COALESCE(z->'shippingCost', '0'::jsonb),
                  'promisedHours', COALESCE(z->'promisedHours', '0'::jsonb)
                ))
                ELSE '[]'::jsonb
              END
            )
          END
        )
        FROM jsonb_array_elements(c."delivery_zones") z
      )
      WHERE c."delivery_zones" IS NOT NULL
        AND jsonb_typeof(c."delivery_zones") = 'array'
        AND jsonb_array_length(c."delivery_zones") > 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Vuelve a una sola opción por zona (la primera). Los valores del enum no
    // se pueden quitar en Postgres: 'Camion' queda.
    await queryRunner.query(`
      UPDATE "companies" c
      SET "delivery_zones" = (
        SELECT jsonb_agg(
          CASE
            WHEN z ? 'options' AND jsonb_array_length(z->'options') > 0 THEN (z - 'options') || jsonb_build_object(
              'fleetType', z->'options'->0->'type',
              'shippingCost', z->'options'->0->'shippingCost',
              'promisedHours', z->'options'->0->'promisedHours'
            )
            ELSE z - 'options'
          END
        )
        FROM jsonb_array_elements(c."delivery_zones") z
      )
      WHERE c."delivery_zones" IS NOT NULL
        AND jsonb_typeof(c."delivery_zones") = 'array'
        AND jsonb_array_length(c."delivery_zones") > 0
    `);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "areas"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "delivery_geo"`);
    await queryRunner.query(`ALTER TABLE "companies" DROP COLUMN IF EXISTS "shipping_config"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "zip_codes"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "weight_incomplete"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "total_weight_kg"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "pickup_info"`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "fleet_type"`);
    await queryRunner.query(`ALTER TABLE "products" DROP COLUMN IF EXISTS "weight_kg"`);
  }
}
