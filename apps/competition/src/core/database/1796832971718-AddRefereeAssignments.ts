import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRefereeAssignments1796832971718 implements MigrationInterface {
  name = 'AddRefereeAssignments1796832971718';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."match_fixed_roles_role_enum" AS ENUM('MAT', 'VAR')
        `);
    await queryRunner.query(`
            CREATE TABLE "match_fixed_roles" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "match_id" integer NOT NULL,
                "role" "public"."match_fixed_roles_role_enum" NOT NULL,
                "event_referee_id" integer NOT NULL,
                CONSTRAINT "PK_6230b9946a31006d81362d43cc3" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_match_fixed_roles_event_referee_id" ON "match_fixed_roles" ("event_referee_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_match_fixed_roles_match_role" ON "match_fixed_roles" ("match_id", "role")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."match_seats_role_enum" AS ENUM('J1', 'J2', 'J3', 'REF')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."match_seats_source_enum" AS ENUM('AUTO', 'MANUAL')
        `);
    await queryRunner.query(`
            CREATE TABLE "match_seats" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "match_id" integer NOT NULL,
                "role" "public"."match_seats_role_enum" NOT NULL,
                "event_referee_id" integer,
                "source" "public"."match_seats_source_enum" NOT NULL DEFAULT 'MANUAL',
                "approved_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_5ab9910e7480efc1e4d2dd38134" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_match_seats_event_referee_id" ON "match_seats" ("event_referee_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_match_seats_match_role" ON "match_seats" ("match_id", "role")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE TABLE "slot_referees" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "slot_id" integer NOT NULL,
                "event_referee_id" integer NOT NULL,
                "approved_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                CONSTRAINT "PK_351afac73867e08bb552524292d" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_slot_referees_event_referee_id" ON "slot_referees" ("event_referee_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_slot_referees_slot_event_referee" ON "slot_referees" ("slot_id", "event_referee_id")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "event_referees"
            ALTER COLUMN "club_id" DROP NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "match_fixed_roles"
            ADD CONSTRAINT "fk_match_fixed_roles_match" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "match_fixed_roles"
            ADD CONSTRAINT "fk_match_fixed_roles_event_referee" FOREIGN KEY ("event_referee_id") REFERENCES "event_referees"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "match_seats"
            ADD CONSTRAINT "fk_match_seats_match" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "match_seats"
            ADD CONSTRAINT "fk_match_seats_event_referee" FOREIGN KEY ("event_referee_id") REFERENCES "event_referees"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "slot_referees"
            ADD CONSTRAINT "fk_slot_referees_slot" FOREIGN KEY ("slot_id") REFERENCES "slots"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "slot_referees"
            ADD CONSTRAINT "fk_slot_referees_event_referee" FOREIGN KEY ("event_referee_id") REFERENCES "event_referees"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "slot_referees" DROP CONSTRAINT "fk_slot_referees_event_referee"
        `);
    await queryRunner.query(`
            ALTER TABLE "slot_referees" DROP CONSTRAINT "fk_slot_referees_slot"
        `);
    await queryRunner.query(`
            ALTER TABLE "match_seats" DROP CONSTRAINT "fk_match_seats_event_referee"
        `);
    await queryRunner.query(`
            ALTER TABLE "match_seats" DROP CONSTRAINT "fk_match_seats_match"
        `);
    await queryRunner.query(`
            ALTER TABLE "match_fixed_roles" DROP CONSTRAINT "fk_match_fixed_roles_event_referee"
        `);
    await queryRunner.query(`
            ALTER TABLE "match_fixed_roles" DROP CONSTRAINT "fk_match_fixed_roles_match"
        `);
    await queryRunner.query(`
            ALTER TABLE "event_referees"
            ALTER COLUMN "club_id"
            SET NOT NULL
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_slot_referees_slot_event_referee"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_slot_referees_event_referee_id"
        `);
    await queryRunner.query(`
            DROP TABLE "slot_referees"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_match_seats_match_role"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_match_seats_event_referee_id"
        `);
    await queryRunner.query(`
            DROP TABLE "match_seats"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."match_seats_source_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."match_seats_role_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_match_fixed_roles_match_role"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_match_fixed_roles_event_referee_id"
        `);
    await queryRunner.query(`
            DROP TABLE "match_fixed_roles"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."match_fixed_roles_role_enum"
        `);
  }
}
