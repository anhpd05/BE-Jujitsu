import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRewards1798138167643 implements MigrationInterface {
  name = 'AddRewards1798138167643';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "rewards" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "code" character varying(50) NOT NULL,
                "name" character varying(100) NOT NULL,
                "image_url" character varying(500) NOT NULL,
                "price" integer NOT NULL,
                "stock" integer NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "display_order" smallint NOT NULL DEFAULT '0',
                "is_active" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_3d947441a48debeb9b7366f8b8c" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_rewards_code" ON "rewards" ("code")
        `);
    await queryRunner.query(`
            CREATE TABLE "reward_redemptions" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "user_id" character varying(35) NOT NULL,
                "reward_id" integer NOT NULL,
                "code" character varying(20) NOT NULL,
                "price" integer NOT NULL,
                "delivered_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_e02d178fa8c54295d8edc8781b3" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_reward_redemptions_reward_id" ON "reward_redemptions" ("reward_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_reward_redemptions_code" ON "reward_redemptions" ("code")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_reward_redemptions_user_reward" ON "reward_redemptions" ("user_id", "reward_id")
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_coin_transactions_user_reason_ref"
        `);
    await queryRunner.query(`
            ALTER TYPE "public"."coin_transactions_reason_enum"
            ADD VALUE 'REWARD'
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_coin_transactions_user_reason_ref" ON "coin_transactions" ("user_id", "reason", "ref")
        `);
    await queryRunner.query(`
            ALTER TABLE "reward_redemptions"
            ADD CONSTRAINT "fk_reward_redemptions_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "reward_redemptions"
            ADD CONSTRAINT "fk_reward_redemptions_reward" FOREIGN KEY ("reward_id") REFERENCES "rewards"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "reward_redemptions" DROP CONSTRAINT "fk_reward_redemptions_reward"
        `);
    await queryRunner.query(`
            ALTER TABLE "reward_redemptions" DROP CONSTRAINT "fk_reward_redemptions_user"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_coin_transactions_user_reason_ref"
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."coin_transactions_reason_enum_old" AS ENUM('MISSION', 'STREAK')
        `);
    await queryRunner.query(`
            ALTER TABLE "coin_transactions"
            ALTER COLUMN "reason" TYPE "public"."coin_transactions_reason_enum_old" USING "reason"::"text"::"public"."coin_transactions_reason_enum_old"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."coin_transactions_reason_enum"
        `);
    await queryRunner.query(`
            ALTER TYPE "public"."coin_transactions_reason_enum_old"
            RENAME TO "coin_transactions_reason_enum"
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_coin_transactions_user_reason_ref" ON "coin_transactions" USING btree ("reason", "ref", "user_id")
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_reward_redemptions_user_reward"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_reward_redemptions_code"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_reward_redemptions_reward_id"
        `);
    await queryRunner.query(`
            DROP TABLE "reward_redemptions"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_rewards_code"
        `);
    await queryRunner.query(`
            DROP TABLE "rewards"
        `);
  }
}
