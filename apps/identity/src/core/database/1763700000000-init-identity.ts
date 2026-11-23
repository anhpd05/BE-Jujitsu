import type { MigrationInterface, QueryRunner } from 'typeorm';

// SQL viết tay để ràng buộc (CHECK, unique lower(email)) đúng ý; DB dùng chung nên không có lệnh revert.
// Sai schema thì viết migration mới (ALTER), không sửa file này sau khi đã chạy.
export class InitIdentity1763700000000 implements MigrationInterface {
  name = 'InitIdentity1763700000000';

  // Tạo 5 bảng (roles, permissions, role_permissions, users, admins) cùng ràng buộc và index.
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "roles" ("id" SERIAL NOT NULL, "code" varchar(32) NOT NULL, "name" varchar(100) NOT NULL,
      CONSTRAINT "PK_roles" PRIMARY KEY ("id"))`);
    await q.query(`CREATE UNIQUE INDEX "uq_roles_code" ON "roles" ("code")`);

    await q.query(`CREATE TABLE "permissions" ("id" SERIAL NOT NULL, "module" varchar(32) NOT NULL, "method" varchar(10) NOT NULL,
      "path" varchar(255) NOT NULL, "name" varchar(255) NOT NULL, CONSTRAINT "PK_permissions" PRIMARY KEY ("id"),
      CONSTRAINT "chk_permissions_method" CHECK ("method" IN ('GET','POST','PUT','PATCH','DELETE')))`);
    await q.query(
      `CREATE UNIQUE INDEX "uq_permissions_method_path" ON "permissions" ("method", "path")`,
    );

    await q.query(`CREATE TABLE "role_permissions" ("role_id" integer NOT NULL, "permission_id" integer NOT NULL,
      CONSTRAINT "PK_role_permissions" PRIMARY KEY ("role_id", "permission_id"),
      CONSTRAINT "fk_role_permissions_role" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE,
      CONSTRAINT "fk_role_permissions_permission" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE)`);

    // '\\_' trong chuỗi TS = '\_' trong SQL: dấu _ thật, không phải ký tự đại diện của LIKE.
    await q.query(`CREATE TABLE "users" ("id" varchar(35) NOT NULL, "email" varchar(254) NOT NULL, "password_hash" varchar(72) NOT NULL,
      "full_name" varchar(100) NOT NULL, "phone" varchar(20), "status" varchar(10) NOT NULL DEFAULT 'ACTIVE',
      "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_users" PRIMARY KEY ("id"),
      CONSTRAINT "ck_users_status" CHECK ("status" IN ('ACTIVE', 'LOCKED')),
      CONSTRAINT "ck_users_id_prefix" CHECK ("id" LIKE 'us\\_%'))`);
    await q.query(
      `CREATE UNIQUE INDEX "uq_users_email_ci" ON "users" (lower("email"))`,
    );

    await q.query(`CREATE TABLE "admins" ("id" varchar(35) NOT NULL, "email" varchar(254) NOT NULL, "password_hash" varchar(72) NOT NULL,
      "full_name" varchar(100) NOT NULL, "status" varchar(10) NOT NULL DEFAULT 'ACTIVE', "role_id" integer NOT NULL,
      "created_at" timestamptz NOT NULL DEFAULT now(), "updated_at" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_admins" PRIMARY KEY ("id"),
      CONSTRAINT "ck_admins_status" CHECK ("status" IN ('ACTIVE', 'LOCKED')),
      CONSTRAINT "ck_admins_id_prefix" CHECK ("id" LIKE 'ad\\_%'),
      CONSTRAINT "fk_admins_role" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT)`);
    await q.query(
      `CREATE UNIQUE INDEX "uq_admins_email_ci" ON "admins" (lower("email"))`,
    );
  }

  // Không revert được: luôn ném lỗi, muốn sửa schema thì viết migration mới.
  async down(): Promise<void> {
    throw new Error('Không hỗ trợ revert: viết migration mới để sửa schema');
  }
}
