import { MigrationInterface, QueryRunner } from 'typeorm';

// Viết tay vì TypeORM không sinh lệnh xóa bảng khi bỏ entity (ngoại lệ "decorator không tả được" của
// rules/doi-schema-db.md). Sàn đổi tên thành slots và mang luôn ngày thi đấu (day_number, date) ở
// MergeDaysIntoSlots1796732050440, nên mats và competition_days (đều trống) không còn dùng.
export class DropMatsAndCompetitionDays1796732050441 implements MigrationInterface {
  name = 'DropMatsAndCompetitionDays1796732050441';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // mats trước: fk_mats_day của mats trỏ vào competition_days.
    await queryRunner.query(`DROP TABLE "mats"`);
    await queryRunner.query(`DROP TABLE "competition_days"`);
  }

  // Dựng lại đúng như AddRegistrationsMatchesSchedules1796225777721 để down() của MergeDaysIntoSlots gắn lại được
  // fk_matches_mat, fk_matches_draft_mat vào mats.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "competition_days" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "day_number" smallint NOT NULL,
                "date" date NOT NULL,
                CONSTRAINT "PK_206159e99f90a00ada3c1e566c2" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_competition_days_event_day" ON "competition_days" ("event_id", "day_number")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE TABLE "mats" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "day_id" integer NOT NULL,
                "name" character varying(50) NOT NULL,
                "start_time" TIME NOT NULL,
                "match_minutes" smallint NOT NULL,
                "rest_minutes" smallint NOT NULL,
                "delay_minutes" smallint NOT NULL DEFAULT '0',
                "max_matches" smallint,
                "display_order" smallint NOT NULL DEFAULT '0',
                CONSTRAINT "PK_5d03adb90c6a958a087d3d5adfa" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_mats_day_id" ON "mats" ("day_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_mats_event_id" ON "mats" ("event_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "competition_days"
            ADD CONSTRAINT "fk_competition_days_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "mats"
            ADD CONSTRAINT "fk_mats_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "mats"
            ADD CONSTRAINT "fk_mats_day" FOREIGN KEY ("day_id") REFERENCES "competition_days"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }
}
