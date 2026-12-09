import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRegistrationsMatchesSchedules1796225777721 implements MigrationInterface {
  name = 'AddRegistrationsMatchesSchedules1796225777721';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."registrations_status_enum" AS ENUM('PENDING', 'CONFIRMED', 'DISQUALIFIED')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."registrations_removal_type_enum" AS ENUM('REMOVED', 'CANCELLED')
        `);
    await queryRunner.query(`
            CREATE TABLE "registrations" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "category_id" integer NOT NULL,
                "athlete_id" integer NOT NULL,
                "status" "public"."registrations_status_enum" NOT NULL DEFAULT 'PENDING',
                "is_lead" boolean,
                "parent_id" integer,
                "snapshot" jsonb,
                "removal_type" "public"."registrations_removal_type_enum",
                "removed_reason" character varying(255),
                "removed_by" character varying(64),
                CONSTRAINT "PK_6013e724d7b22929da9cd7282d1" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_registrations_athlete_id" ON "registrations" ("athlete_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_registrations_parent_id" ON "registrations" ("parent_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_registrations_event_id" ON "registrations" ("event_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_registrations_category_athlete" ON "registrations" ("category_id", "athlete_id")
            WHERE "deleted_at" IS NULL
        `);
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
            CREATE TYPE "public"."matches_next_corner_enum" AS ENUM('RED', 'BLUE')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."matches_status_enum" AS ENUM('SCHEDULED', 'FIGHTING', 'FINISHED', 'BYE')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."matches_win_corner_enum" AS ENUM('RED', 'BLUE', 'DRAW')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."matches_result_type_enum" AS ENUM(
                'KO',
                'TKO',
                'SUBMISSION',
                'DECISION',
                'DRAW',
                'NC',
                'WALKOVER'
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "matches" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "category_id" integer NOT NULL,
                "round_number" smallint NOT NULL,
                "branch_position" smallint NOT NULL,
                "red_registration_id" integer,
                "blue_registration_id" integer,
                "next_match_id" integer,
                "next_corner" "public"."matches_next_corner_enum",
                "status" "public"."matches_status_enum" NOT NULL DEFAULT 'SCHEDULED',
                "win_corner" "public"."matches_win_corner_enum",
                "result_type" "public"."matches_result_type_enum",
                "win_method_desc" text,
                "finish_round" smallint,
                "finish_time" character varying(8),
                "bout_number" integer,
                "mat_id" integer,
                "queue_position" smallint,
                "draft_mat_id" integer,
                "draft_queue_position" smallint,
                CONSTRAINT "PK_8a22c7b2e0828988d51256117f4" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_matches_category_round_branch" ON "matches" ("category_id", "round_number", "branch_position")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_matches_event_bout" ON "matches" ("event_id", "bout_number")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_blue_registration_id" ON "matches" ("blue_registration_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_red_registration_id" ON "matches" ("red_registration_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_draft_mat_id" ON "matches" ("draft_mat_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_mat_id" ON "matches" ("mat_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_category_id" ON "matches" ("category_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_matches_event_id" ON "matches" ("event_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "disciplines"
            ADD "round_count" smallint NOT NULL DEFAULT '2'
        `);
    await queryRunner.query(`
            ALTER TABLE "disciplines"
            ADD "round_seconds" integer NOT NULL DEFAULT '180'
        `);
    await queryRunner.query(`
            ALTER TABLE "events"
            ADD "schedule_published_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."categories_bracket_state_enum" AS ENUM('NONE', 'DRAFT', 'PUBLISHED')
        `);
    await queryRunner.query(`
            ALTER TABLE "categories"
            ADD "bracket_state" "public"."categories_bracket_state_enum" NOT NULL DEFAULT 'NONE'
        `);
    await queryRunner.query(`
            ALTER TABLE "registrations"
            ADD CONSTRAINT "fk_registrations_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "registrations"
            ADD CONSTRAINT "fk_registrations_category" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "registrations"
            ADD CONSTRAINT "fk_registrations_athlete" FOREIGN KEY ("athlete_id") REFERENCES "athletes"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "registrations"
            ADD CONSTRAINT "fk_registrations_parent" FOREIGN KEY ("parent_id") REFERENCES "registrations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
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
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_category" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_red_registration" FOREIGN KEY ("red_registration_id") REFERENCES "registrations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_blue_registration" FOREIGN KEY ("blue_registration_id") REFERENCES "registrations"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_next_match" FOREIGN KEY ("next_match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_mat" FOREIGN KEY ("mat_id") REFERENCES "mats"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD CONSTRAINT "fk_matches_draft_mat" FOREIGN KEY ("draft_mat_id") REFERENCES "mats"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_draft_mat"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_mat"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_next_match"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_blue_registration"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_red_registration"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_category"
        `);
    await queryRunner.query(`
            ALTER TABLE "matches" DROP CONSTRAINT "fk_matches_event"
        `);
    await queryRunner.query(`
            ALTER TABLE "mats" DROP CONSTRAINT "fk_mats_day"
        `);
    await queryRunner.query(`
            ALTER TABLE "mats" DROP CONSTRAINT "fk_mats_event"
        `);
    await queryRunner.query(`
            ALTER TABLE "competition_days" DROP CONSTRAINT "fk_competition_days_event"
        `);
    await queryRunner.query(`
            ALTER TABLE "registrations" DROP CONSTRAINT "fk_registrations_parent"
        `);
    await queryRunner.query(`
            ALTER TABLE "registrations" DROP CONSTRAINT "fk_registrations_athlete"
        `);
    await queryRunner.query(`
            ALTER TABLE "registrations" DROP CONSTRAINT "fk_registrations_category"
        `);
    await queryRunner.query(`
            ALTER TABLE "registrations" DROP CONSTRAINT "fk_registrations_event"
        `);
    await queryRunner.query(`
            ALTER TABLE "categories" DROP COLUMN "bracket_state"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."categories_bracket_state_enum"
        `);
    await queryRunner.query(`
            ALTER TABLE "events" DROP COLUMN "schedule_published_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "disciplines" DROP COLUMN "round_seconds"
        `);
    await queryRunner.query(`
            ALTER TABLE "disciplines" DROP COLUMN "round_count"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_event_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_category_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_mat_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_draft_mat_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_red_registration_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_matches_blue_registration_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_matches_event_bout"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_matches_category_round_branch"
        `);
    await queryRunner.query(`
            DROP TABLE "matches"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."matches_result_type_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."matches_win_corner_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."matches_status_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."matches_next_corner_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_mats_event_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_mats_day_id"
        `);
    await queryRunner.query(`
            DROP TABLE "mats"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_competition_days_event_day"
        `);
    await queryRunner.query(`
            DROP TABLE "competition_days"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_registrations_category_athlete"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_registrations_event_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_registrations_parent_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_registrations_athlete_id"
        `);
    await queryRunner.query(`
            DROP TABLE "registrations"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."registrations_removal_type_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."registrations_status_enum"
        `);
  }
}
