import { MigrationInterface, QueryRunner } from 'typeorm';

export class MergeDaysIntoSlots1796732050440 implements MigrationInterface {
  name = 'MergeDaysIntoSlots1796732050440';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_mat"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_draft_mat"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_draft_mat_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_mat_id"
        `);
    await queryRunner.query(`
            CREATE TABLE "slots" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "day_number" smallint NOT NULL,
                "date" date NOT NULL,
                "name" character varying(50) NOT NULL,
                "start_time" TIME NOT NULL,
                "match_minutes" smallint NOT NULL,
                "rest_minutes" smallint NOT NULL,
                "delay_minutes" smallint NOT NULL DEFAULT '0',
                "max_matches" smallint,
                "display_order" smallint NOT NULL DEFAULT '0',
                CONSTRAINT "PK_8b553bb1941663b63fd38405e42" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_slots_event_id" ON "slots" ("event_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP COLUMN "mat_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP COLUMN "draft_mat_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD "slot_id" integer
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD "draft_slot_id" integer
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_draft_slot_id" ON "matches" ("draft_slot_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_slot_id" ON "matches" ("slot_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "slots"
            ADD CONSTRAINT "fk_slots_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_slot" FOREIGN KEY ("slot_id") REFERENCES "slots"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_draft_slot" FOREIGN KEY ("draft_slot_id") REFERENCES "slots"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_draft_slot"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_slot"
        `);
    await queryRunner.query(`
            ALTER TABLE "slots" DROP CONSTRAINT "fk_slots_event"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_slot_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_draft_slot_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP COLUMN "draft_slot_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP COLUMN "slot_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD "draft_mat_id" integer
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD "mat_id" integer
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_slots_event_id"
        `);
    await queryRunner.query(`
            DROP TABLE "slots"
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_mat_id" ON "matches" USING btree ("mat_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_draft_mat_id" ON "matches" USING btree ("draft_mat_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_draft_mat" FOREIGN KEY ("draft_mat_id") REFERENCES "mats"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_mat" FOREIGN KEY ("mat_id") REFERENCES "mats"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }
}
