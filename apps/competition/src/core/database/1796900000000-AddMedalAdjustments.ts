import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMedalAdjustments1796900000000 implements MigrationInterface {
  name = 'AddMedalAdjustments1796900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."medal_adjustments_decision_enum" AS ENUM('NONE', 'WAIVED')
        `);
    await queryRunner.query(`
            CREATE TABLE "medal_adjustments" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "category_id" integer NOT NULL,
                "registration_id" integer NOT NULL,
                "eligible" boolean NOT NULL DEFAULT true,
                "btc_points" smallint,
                "decision" "public"."medal_adjustments_decision_enum",
                CONSTRAINT "PK_fde9fd1a6d402817eb939ebc54f" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_medal_adjustments_category_registration" ON "medal_adjustments" ("category_id", "registration_id")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "medal_adjustments"
            ADD CONSTRAINT "fk_medal_adjustments_category" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "medal_adjustments"
            ADD CONSTRAINT "fk_medal_adjustments_registration" FOREIGN KEY ("registration_id") REFERENCES "registrations"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "medal_adjustments" DROP CONSTRAINT "fk_medal_adjustments_registration"
        `);
    await queryRunner.query(`
            ALTER TABLE "medal_adjustments" DROP CONSTRAINT "fk_medal_adjustments_category"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_medal_adjustments_category_registration"
        `);
    await queryRunner.query(`
            DROP TABLE "medal_adjustments"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."medal_adjustments_decision_enum"
        `);
  }
}
