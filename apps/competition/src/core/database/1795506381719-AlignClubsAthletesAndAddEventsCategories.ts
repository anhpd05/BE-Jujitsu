import { MigrationInterface, QueryRunner } from 'typeorm';

// Sinh bằng competition:migration-generate. Đưa clubs, athletes về chuẩn entity mới (thêm deleted_at, bỏ CHECK giới tính:
// giá trị hợp lệ chặn ở code), thêm 3 bảng disciplines, events, categories. Dữ liệu clubs, athletes giữ nguyên.
export class AlignClubsAthletesAndAddEventsCategories1795506381719 implements MigrationInterface {
  name = 'AlignClubsAthletesAndAddEventsCategories1795506381719';

  // Bỏ CHECK giới tính, tạo 3 bảng mới cùng index và khóa ngoại, thêm cột deleted_at cho clubs, athletes.
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "athletes" DROP CONSTRAINT "ck_athletes_gender"
        `);
    await queryRunner.query(`
            CREATE TABLE "disciplines" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "code" character varying(50) NOT NULL,
                "name" character varying(100) NOT NULL,
                "short_code" character varying(10) NOT NULL DEFAULT '',
                "description" text NOT NULL DEFAULT '',
                "display_order" integer NOT NULL DEFAULT '0',
                "is_active" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_9b25ea6da0741577a73c9e90aad" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_disciplines_code" ON "disciplines" ("code")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."events_status_enum" AS ENUM('UPCOMING', 'LIVE', 'ENDED')
        `);
    await queryRunner.query(`
            CREATE TABLE "events" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "name" character varying(255) NOT NULL,
                "start_time" TIMESTAMP WITH TIME ZONE NOT NULL,
                "location_name" character varying(255) NOT NULL DEFAULT '',
                "location_address" text NOT NULL DEFAULT '',
                "poster_url" character varying(500),
                "status" "public"."events_status_enum" NOT NULL DEFAULT 'UPCOMING',
                "is_public" boolean NOT NULL DEFAULT true,
                "registration_open_at" TIMESTAMP WITH TIME ZONE,
                "registration_close_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_40731c7151fe4be3116e45ddf73" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_events_name" ON "events" ("name")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."categories_gender_enum" AS ENUM('M', 'F')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."categories_type_enum" AS ENUM('INDIVIDUAL', 'TEAM')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."categories_bracket_type_enum" AS ENUM('SINGLE_ELIMINATION', 'ROUND_ROBIN')
        `);
    await queryRunner.query(`
            CREATE TABLE "categories" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "discipline_id" integer NOT NULL,
                "name" character varying(255) NOT NULL,
                "code" character varying(50) NOT NULL DEFAULT '',
                "weight_class" character varying(10),
                "gender" "public"."categories_gender_enum",
                "age_min" smallint,
                "age_max" smallint,
                "type" "public"."categories_type_enum" NOT NULL DEFAULT 'INDIVIDUAL',
                "bracket_type" "public"."categories_bracket_type_enum" NOT NULL DEFAULT 'SINGLE_ELIMINATION',
                "max_participants" integer,
                "is_locked" boolean NOT NULL DEFAULT false,
                CONSTRAINT "PK_24dbc6126a28ff948da33e97d3b" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_categories_discipline_id" ON "categories" ("discipline_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_categories_event_name" ON "categories" ("event_id", "name")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "clubs"
            ADD "deleted_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "athletes"
            ADD "deleted_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "categories"
            ADD CONSTRAINT "fk_categories_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "categories"
            ADD CONSTRAINT "fk_categories_discipline" FOREIGN KEY ("discipline_id") REFERENCES "disciplines"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  // Hoàn tác đúng theo thứ tự ngược lại; bảng events, categories, disciplines bị xóa cùng dữ liệu trong đó.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "categories" DROP CONSTRAINT "fk_categories_discipline"
        `);
    await queryRunner.query(`
            ALTER TABLE "categories" DROP CONSTRAINT "fk_categories_event"
        `);
    await queryRunner.query(`
            ALTER TABLE "athletes" DROP COLUMN "deleted_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "clubs" DROP COLUMN "deleted_at"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_categories_event_name"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_categories_discipline_id"
        `);
    await queryRunner.query(`
            DROP TABLE "categories"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."categories_bracket_type_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."categories_type_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."categories_gender_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_events_name"
        `);
    await queryRunner.query(`
            DROP TABLE "events"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."events_status_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_disciplines_code"
        `);
    await queryRunner.query(`
            DROP TABLE "disciplines"
        `);
    await queryRunner.query(`
            ALTER TABLE "athletes"
            ADD CONSTRAINT "ck_athletes_gender" CHECK (
                    (
                        (gender)::text = ANY (
                            (
                                ARRAY ['M'::character varying, 'F'::character varying]
                            )::text []
                        )
                    )
                )
        `);
  }
}
