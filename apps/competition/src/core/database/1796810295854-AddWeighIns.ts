import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWeighIns1796810295854 implements MigrationInterface {
  name = 'AddWeighIns1796810295854';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."weigh_ins_status_enum" AS ENUM('PASS', 'FAIL')
        `);
    await queryRunner.query(`
            CREATE TABLE "weigh_ins" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "registration_id" integer NOT NULL,
                "day_number" smallint NOT NULL,
                "weigh_time" character varying(5),
                "weight_kg" numeric(5, 2),
                "status" "public"."weigh_ins_status_enum",
                "committed_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_0ae474a8faf84563b894940979c" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_weigh_ins_event_registration_day" ON "weigh_ins" ("event_id", "registration_id", "day_number")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_weigh_ins_event_day" ON "weigh_ins" ("event_id", "day_number")
        `);
    await queryRunner.query(`
            ALTER TABLE "weigh_ins"
            ADD CONSTRAINT "fk_weigh_ins_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "weigh_ins"
            ADD CONSTRAINT "fk_weigh_ins_registration" FOREIGN KEY ("registration_id") REFERENCES "registrations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "weigh_ins" DROP CONSTRAINT "fk_weigh_ins_registration"
        `);
    await queryRunner.query(`
            ALTER TABLE "weigh_ins" DROP CONSTRAINT "fk_weigh_ins_event"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_weigh_ins_event_day"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_weigh_ins_event_registration_day"
        `);
    await queryRunner.query(`
            DROP TABLE "weigh_ins"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."weigh_ins_status_enum"
        `);
  }
}
