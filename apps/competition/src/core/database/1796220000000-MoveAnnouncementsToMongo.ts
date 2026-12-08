import { MigrationInterface, QueryRunner } from 'typeorm';

// Thông báo của giải chuyển sang Mongo competition_content_db (nội dung của competition, theo thiết kế của nhóm), nên
// bỏ bảng event_announcements mà migration 1796218940294 vừa tạo. Viết tay vì migration:generate không sinh lệnh xóa
// bảng đã gỡ khỏi COMPETITION_ENTITIES. down() dựng lại đúng bảng cũ (không có dữ liệu).
export class MoveAnnouncementsToMongo1796220000000 implements MigrationInterface {
  name = 'MoveAnnouncementsToMongo1796220000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "event_announcements" DROP CONSTRAINT "fk_event_announcements_event"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_event_announcements_event_id"
        `);
    await queryRunner.query(`
            DROP TABLE "event_announcements"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."event_announcements_push_status_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."event_announcements_type_enum"
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."event_announcements_type_enum" AS ENUM('SCHEDULE', 'RESULT', 'GENERAL', 'RULE')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."event_announcements_push_status_enum" AS ENUM('NONE', 'SENT', 'FAILED')
        `);
    await queryRunner.query(`
            CREATE TABLE "event_announcements" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_id" integer NOT NULL,
                "type" "public"."event_announcements_type_enum" NOT NULL DEFAULT 'GENERAL',
                "title" character varying(200) NOT NULL,
                "body" text NOT NULL DEFAULT '',
                "image_url" character varying(500),
                "display_order" integer NOT NULL DEFAULT '0',
                "is_visible" boolean NOT NULL DEFAULT true,
                "push_status" "public"."event_announcements_push_status_enum" NOT NULL DEFAULT 'NONE',
                "pushed_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_b065d05dce58443282430cfd345" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_event_announcements_event_id" ON "event_announcements" ("event_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "event_announcements"
            ADD CONSTRAINT "fk_event_announcements_event" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }
}
