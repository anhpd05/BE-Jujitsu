import type { MigrationInterface, QueryRunner } from 'typeorm';

// SQL viết tay để ràng buộc (CHECK, unique có điều kiện, khóa ngoại RESTRICT) đúng ý; DB dùng chung nên không có revert.
// Sai schema thì viết migration mới (ALTER), không sửa file này sau khi đã chạy.
export class InitCompetition1763950000000 implements MigrationInterface {
  name = 'InitCompetition1763950000000';

  // Tạo 2 bảng clubs, athletes cùng ràng buộc và index.
  async up(q: QueryRunner): Promise<void> {
    // Cột chữ tùy chọn để '' thay vì NULL: FE gửi và nhận chuỗi rỗng khi chưa có.
    await q.query(`CREATE TABLE "clubs" ("id" SERIAL NOT NULL, "name" varchar(255) NOT NULL,
      "short_name" varchar(32) NOT NULL DEFAULT '', "city" varchar(100) NOT NULL DEFAULT '',
      "email" varchar(254) NOT NULL DEFAULT '', "contact_name" varchar(100) NOT NULL DEFAULT '',
      "contact_phone" varchar(20) NOT NULL DEFAULT '', "color" varchar(7) NOT NULL DEFAULT '#3A3A40',
      "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_clubs" PRIMARY KEY ("id"))`);
    // Tên viết tắt không trùng (không phân biệt hoa thường); nhiều CLB để trống thì không tính.
    await q.query(
      `CREATE UNIQUE INDEX "uq_clubs_short_name_ci" ON "clubs" (lower("short_name")) WHERE "short_name" <> ''`,
    );

    // ON DELETE RESTRICT: không xóa được CLB còn VĐV (repository đổi lỗi này thành 409 CLUB_IN_USE).
    await q.query(`CREATE TABLE "athletes" ("id" SERIAL NOT NULL, "club_id" integer NOT NULL,
      "full_name" varchar(255) NOT NULL, "gender" varchar(1) NOT NULL, "dob" date,
      "cccd" varchar(20) NOT NULL DEFAULT '', "cccd_front_url" varchar(500), "cccd_back_url" varchar(500),
      "avatar_url" varchar(500), "is_active" boolean NOT NULL DEFAULT true,
      "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_athletes" PRIMARY KEY ("id"),
      CONSTRAINT "ck_athletes_gender" CHECK ("gender" IN ('M', 'F')),
      CONSTRAINT "fk_athletes_club" FOREIGN KEY ("club_id") REFERENCES "clubs"("id") ON DELETE RESTRICT)`);
    await q.query(
      `CREATE INDEX "idx_athletes_club_id" ON "athletes" ("club_id")`,
    );
  }

  // Không revert được: luôn ném lỗi, muốn sửa schema thì viết migration mới.
  async down(): Promise<void> {
    throw new Error('Không hỗ trợ revert: viết migration mới để sửa schema');
  }
}
