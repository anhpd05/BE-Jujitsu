import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRefereesAndEventReferees1796752558975 implements MigrationInterface {
  name = 'AddRefereesAndEventReferees1796752558975';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "referees" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "full_name" character varying(255) NOT NULL,
                "level" character varying(50) NOT NULL DEFAULT '',
                "nationality" character varying(50) NOT NULL DEFAULT '',
                "birth_year" integer,
                "club_id" integer,
                CONSTRAINT "PK_9523afd244400e06b541556df42" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_referees_club_id" ON "referees" ("club_id")
        `);
    await queryRunner.query(`
            CREATE TABLE "event_referees" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "referee_id" integer NOT NULL,
                "full_name" character varying(255) NOT NULL,
                "level" character varying(50) NOT NULL DEFAULT '',
                "nationality" character varying(50) NOT NULL DEFAULT '',
                "birth_year" integer,
                "club_id" integer NOT NULL,
                "club_name" character varying(255) NOT NULL,
                "club_short_name" character varying(32) NOT NULL DEFAULT '',
                "captured_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "is_neutral" boolean NOT NULL DEFAULT false,
                "note" character varying(255) NOT NULL DEFAULT '',
                CONSTRAINT "PK_9492f7d13f99e5f3df8163f8784" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_event_referees_referee_id" ON "event_referees" ("referee_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_event_referees_event_referee" ON "event_referees" ("event_id", "referee_id")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "referees"
            ADD CONSTRAINT "fk_referees_club" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE
            SET NULL ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "event_referees"
            ADD CONSTRAINT "fk_event_referees_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "event_referees"
            ADD CONSTRAINT "fk_event_referees_referee" FOREIGN KEY ("referee_id") REFERENCES "referees"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "event_referees" DROP CONSTRAINT "fk_event_referees_referee"
        `);
    await queryRunner.query(`
            ALTER TABLE "event_referees" DROP CONSTRAINT "fk_event_referees_event"
        `);
    await queryRunner.query(`
            ALTER TABLE "referees" DROP CONSTRAINT "fk_referees_club"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_event_referees_event_referee"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_event_referees_referee_id"
        `);
    await queryRunner.query(`
            DROP TABLE "event_referees"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_referees_club_id"
        `);
    await queryRunner.query(`
            DROP TABLE "referees"
        `);
  }
}
