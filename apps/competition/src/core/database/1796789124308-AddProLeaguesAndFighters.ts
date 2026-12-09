import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddProLeaguesAndFighters1796789124308 implements MigrationInterface {
  name = 'AddProLeaguesAndFighters1796789124308';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."pro_leagues_kind_enum" AS ENUM(
                'PRO_EVENT',
                'PRO_ROAD',
                'AMATEUR_MULTI',
                'AMATEUR_REGION'
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "pro_leagues" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "name" character varying(255) NOT NULL,
                "kind" "public"."pro_leagues_kind_enum" NOT NULL,
                "season" character varying(50) NOT NULL,
                "is_active" boolean NOT NULL DEFAULT true,
                "archived_events" integer NOT NULL DEFAULT '0',
                CONSTRAINT "PK_d6b6069de3d6f4a9da5bb76ada8" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."pro_events_status_enum" AS ENUM('UPCOMING', 'LIVE', 'ENDED')
        `);
    await queryRunner.query(`
            CREATE TABLE "pro_events" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "league_id" integer NOT NULL,
                "name" character varying(255) NOT NULL,
                "start_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "venue" character varying(255) NOT NULL,
                "status" "public"."pro_events_status_enum" NOT NULL DEFAULT 'UPCOMING',
                CONSTRAINT "PK_dd1d73a9896dea28b3100cd83f4" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_pro_events_league_id" ON "pro_events" ("league_id")
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."pro_fighters_corner_enum" AS ENUM('RED', 'BLUE')
        `);
    await queryRunner.query(`
            CREATE TABLE "pro_fighters" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "full_name" character varying(255) NOT NULL,
                "nickname" character varying(50),
                "division" character varying(50) NOT NULL,
                "unit" character varying(50) NOT NULL,
                "corner" "public"."pro_fighters_corner_enum" NOT NULL DEFAULT 'RED',
                "rank" smallint,
                "base_win" smallint NOT NULL DEFAULT '0',
                "base_loss" smallint NOT NULL DEFAULT '0',
                "base_draw" smallint NOT NULL DEFAULT '0',
                "is_active" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_0a8fc39c6a46c8b1f8f730de61a" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."pro_bouts_winner_enum" AS ENUM('RED', 'BLUE', 'DRAW')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."pro_bouts_method_enum" AS ENUM('DECISION', 'SUBMISSION', 'KO', 'TKO', 'DRAW')
        `);
    await queryRunner.query(`
            CREATE TABLE "pro_bouts" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "red_fighter_id" integer NOT NULL,
                "blue_fighter_id" integer NOT NULL,
                "card_order" smallint NOT NULL,
                "is_main_event" boolean NOT NULL DEFAULT false,
                "winner" "public"."pro_bouts_winner_enum",
                "method" "public"."pro_bouts_method_enum",
                CONSTRAINT "PK_26849da1627d618837546856b24" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_pro_bouts_blue_fighter_id" ON "pro_bouts" ("blue_fighter_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_pro_bouts_red_fighter_id" ON "pro_bouts" ("red_fighter_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_pro_bouts_event_id" ON "pro_bouts" ("event_id")
        `);
    await queryRunner.query(`
            CREATE TABLE "pro_rank_tables" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "code" character varying(50) NOT NULL,
                "label" character varying(255) NOT NULL,
                "published_at" TIMESTAMP WITH TIME ZONE,
                "ranked_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_71f26a185f389b9ee08a61b47e0" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_pro_rank_tables_code" ON "pro_rank_tables" ("code")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE TABLE "pro_rank_rows" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "table_id" integer NOT NULL,
                "fighter_id" integer,
                "name" character varying(255) NOT NULL,
                "unit" character varying(50) NOT NULL,
                "points" integer NOT NULL DEFAULT '0',
                "move" smallint NOT NULL DEFAULT '0',
                "position" smallint NOT NULL,
                CONSTRAINT "PK_c6dac9f816b0a008e97e49602ea" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_pro_rank_rows_fighter_id" ON "pro_rank_rows" ("fighter_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_pro_rank_rows_table_id" ON "pro_rank_rows" ("table_id")
        `);
    await queryRunner.query(`
            CREATE TABLE "pro_rank_counted_bouts" (
                "table_id" integer NOT NULL,
                "bout_id" integer NOT NULL,
                CONSTRAINT "PK_9ced2dabe2130f032f2cbf89803" PRIMARY KEY ("table_id", "bout_id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_b14548b936ea94ca7c5c131223" ON "pro_rank_counted_bouts" ("table_id")
        `);
    await queryRunner.query(`
            CREATE INDEX "IDX_36a84e1ad0e5352fb88b24c2f1" ON "pro_rank_counted_bouts" ("bout_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_events"
            ADD CONSTRAINT "fk_pro_events_league" FOREIGN KEY ("league_id") REFERENCES "pro_leagues"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_bouts"
            ADD CONSTRAINT "fk_pro_bouts_event" FOREIGN KEY ("event_id") REFERENCES "pro_events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_bouts"
            ADD CONSTRAINT "fk_pro_bouts_red_fighter" FOREIGN KEY ("red_fighter_id") REFERENCES "pro_fighters"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_bouts"
            ADD CONSTRAINT "fk_pro_bouts_blue_fighter" FOREIGN KEY ("blue_fighter_id") REFERENCES "pro_fighters"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_rank_rows"
            ADD CONSTRAINT "fk_pro_rank_rows_table" FOREIGN KEY ("table_id") REFERENCES "pro_rank_tables"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_rank_rows"
            ADD CONSTRAINT "fk_pro_rank_rows_fighter" FOREIGN KEY ("fighter_id") REFERENCES "pro_fighters"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_rank_counted_bouts"
            ADD CONSTRAINT "fk_pro_rank_counted_bouts_table" FOREIGN KEY ("table_id") REFERENCES "pro_rank_tables"("id") ON DELETE CASCADE ON UPDATE CASCADE
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_rank_counted_bouts"
            ADD CONSTRAINT "fk_pro_rank_counted_bouts_bout" FOREIGN KEY ("bout_id") REFERENCES "pro_bouts"("id") ON DELETE CASCADE ON UPDATE CASCADE
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "pro_rank_counted_bouts" DROP CONSTRAINT "fk_pro_rank_counted_bouts_bout"
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_rank_counted_bouts" DROP CONSTRAINT "fk_pro_rank_counted_bouts_table"
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_rank_rows" DROP CONSTRAINT "fk_pro_rank_rows_fighter"
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_rank_rows" DROP CONSTRAINT "fk_pro_rank_rows_table"
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_bouts" DROP CONSTRAINT "fk_pro_bouts_blue_fighter"
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_bouts" DROP CONSTRAINT "fk_pro_bouts_red_fighter"
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_bouts" DROP CONSTRAINT "fk_pro_bouts_event"
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_events" DROP CONSTRAINT "fk_pro_events_league"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_36a84e1ad0e5352fb88b24c2f1"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."IDX_b14548b936ea94ca7c5c131223"
        `);
    await queryRunner.query(`
            DROP TABLE "pro_rank_counted_bouts"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_pro_rank_rows_table_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_pro_rank_rows_fighter_id"
        `);
    await queryRunner.query(`
            DROP TABLE "pro_rank_rows"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_pro_rank_tables_code"
        `);
    await queryRunner.query(`
            DROP TABLE "pro_rank_tables"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_pro_bouts_event_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_pro_bouts_red_fighter_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_pro_bouts_blue_fighter_id"
        `);
    await queryRunner.query(`
            DROP TABLE "pro_bouts"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."pro_bouts_method_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."pro_bouts_winner_enum"
        `);
    await queryRunner.query(`
            DROP TABLE "pro_fighters"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."pro_fighters_corner_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_pro_events_league_id"
        `);
    await queryRunner.query(`
            DROP TABLE "pro_events"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."pro_events_status_enum"
        `);
    await queryRunner.query(`
            DROP TABLE "pro_leagues"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."pro_leagues_kind_enum"
        `);
  }
}
