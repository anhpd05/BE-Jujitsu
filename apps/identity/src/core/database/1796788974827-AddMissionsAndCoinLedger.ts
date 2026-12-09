import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissionsAndCoinLedger1796788974827 implements MigrationInterface {
  name = 'AddMissionsAndCoinLedger1796788974827';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."coin_transactions_reason_enum" AS ENUM('MISSION', 'STREAK')
        `);
    await queryRunner.query(`
            CREATE TABLE "coin_transactions" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "user_id" character varying(35) NOT NULL,
                "amount" integer NOT NULL,
                "reason" "public"."coin_transactions_reason_enum" NOT NULL,
                "ref" character varying(80) NOT NULL,
                CONSTRAINT "PK_7dad7cc20e8e6f4700b04928e12" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_coin_transactions_user_reason_ref" ON "coin_transactions" ("user_id", "reason", "ref")
        `);
    await queryRunner.query(`
            CREATE TABLE "login_streaks" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "user_id" character varying(35) NOT NULL,
                "day" smallint NOT NULL DEFAULT '0',
                "last_claimed_on" date,
                CONSTRAINT "REL_742b5613522151ee76a42ae175" UNIQUE ("user_id"),
                CONSTRAINT "PK_43b2879cf1f780e46797f2af961" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_login_streaks_user_id" ON "login_streaks" ("user_id")
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."missions_period_enum" AS ENUM('DAILY', 'WEEKLY')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."missions_action_enum" AS ENUM(
                'LOGIN',
                'WATCH_VIDEO',
                'WATCH_LIVE',
                'READ_RULES',
                'VIEW_ATHLETE',
                'BUY_PRODUCT'
            )
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."missions_tracking_enum" AS ENUM('CLIENT', 'SYSTEM')
        `);
    await queryRunner.query(`
            CREATE TABLE "missions" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "code" character varying(50) NOT NULL,
                "title" character varying(100) NOT NULL,
                "icon" character varying(50) NOT NULL,
                "reward" integer NOT NULL,
                "target" smallint NOT NULL,
                "period" "public"."missions_period_enum" NOT NULL,
                "action" "public"."missions_action_enum" NOT NULL,
                "tracking" "public"."missions_tracking_enum" NOT NULL,
                "display_order" smallint NOT NULL DEFAULT '0',
                "is_active" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_787aebb1ac5923c9904043c6309" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_missions_code" ON "missions" ("code")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."user_missions_status_enum" AS ENUM('IN_PROGRESS', 'CLAIMABLE', 'CLAIMED')
        `);
    await queryRunner.query(`
            CREATE TABLE "user_missions" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "user_id" character varying(35) NOT NULL,
                "mission_id" integer NOT NULL,
                "period_key" character varying(10) NOT NULL,
                "progress" smallint NOT NULL DEFAULT '0',
                "status" "public"."user_missions_status_enum" NOT NULL DEFAULT 'IN_PROGRESS',
                "claimed_at" TIMESTAMP WITH TIME ZONE,
                "seen_refs" jsonb NOT NULL DEFAULT '[]',
                CONSTRAINT "PK_252d92542f9926e799c0161ac46" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_user_missions_mission_id" ON "user_missions" ("mission_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_user_missions_user_mission_period" ON "user_missions" ("user_id", "mission_id", "period_key")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "coin_transactions"
            ADD CONSTRAINT "fk_coin_transactions_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "login_streaks"
            ADD CONSTRAINT "fk_login_streaks_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "user_missions"
            ADD CONSTRAINT "fk_user_missions_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "user_missions"
            ADD CONSTRAINT "fk_user_missions_mission" FOREIGN KEY ("mission_id") REFERENCES "missions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "user_missions" DROP CONSTRAINT "fk_user_missions_mission"
        `);
    await queryRunner.query(`
            ALTER TABLE "user_missions" DROP CONSTRAINT "fk_user_missions_user"
        `);
    await queryRunner.query(`
            ALTER TABLE "login_streaks" DROP CONSTRAINT "fk_login_streaks_user"
        `);
    await queryRunner.query(`
            ALTER TABLE "coin_transactions" DROP CONSTRAINT "fk_coin_transactions_user"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_user_missions_user_mission_period"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_user_missions_mission_id"
        `);
    await queryRunner.query(`
            DROP TABLE "user_missions"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."user_missions_status_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_missions_code"
        `);
    await queryRunner.query(`
            DROP TABLE "missions"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."missions_tracking_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."missions_action_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."missions_period_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_login_streaks_user_id"
        `);
    await queryRunner.query(`
            DROP TABLE "login_streaks"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_coin_transactions_user_reason_ref"
        `);
    await queryRunner.query(`
            DROP TABLE "coin_transactions"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."coin_transactions_reason_enum"
        `);
  }
}
