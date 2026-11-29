import { MigrationInterface, QueryRunner } from 'typeorm';

// Ver ADR-030: verificación de repartidores independientes. Los que ya
// existían quedan en 'pending' (tienen que mandar su documentación).
export class DeliveryVerification1790840000000 implements MigrationInterface {
  name = 'DeliveryVerification1790840000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "delivery_verification_status_enum" AS ENUM ('pending', 'in_review', 'approved', 'rejected')`,
    );
    await queryRunner.query(
      `ALTER TABLE "deliveries" ADD COLUMN "verification_status" "delivery_verification_status_enum" NOT NULL DEFAULT 'pending'`,
    );
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN "birth_date" date`);
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN "verification_rejection_reason" character varying(500)`);
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN "verification_submitted_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN "verified_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "deliveries" ADD COLUMN "verified_by" character varying(200)`);

    await queryRunner.query(
      `CREATE TYPE "delivery_document_type_enum" AS ENUM ('dni_front', 'dni_back', 'selfie', 'driver_license', 'vehicle_insurance')`,
    );
    await queryRunner.query(`
      CREATE TABLE "delivery_documents" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "delivery_id" uuid NOT NULL,
        "type" "delivery_document_type_enum" NOT NULL,
        "storage_key" character varying(300) NOT NULL,
        "content_type" character varying(100) NOT NULL,
        "size_bytes" integer NOT NULL,
        "original_name" character varying(255),
        "expires_at" date,
        "uploaded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_delivery_documents" PRIMARY KEY ("id"),
        CONSTRAINT "FK_delivery_documents_delivery" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_delivery_documents_delivery_type" ON "delivery_documents" ("delivery_id", "type")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "delivery_documents"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "delivery_document_type_enum"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "verified_by"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "verified_at"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "verification_submitted_at"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "verification_rejection_reason"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "birth_date"`);
    await queryRunner.query(`ALTER TABLE "deliveries" DROP COLUMN IF EXISTS "verification_status"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "delivery_verification_status_enum"`);
  }
}
