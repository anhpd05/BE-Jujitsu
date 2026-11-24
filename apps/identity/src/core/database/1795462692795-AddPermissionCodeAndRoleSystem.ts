import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPermissionCodeAndRoleSystem1795462692795 implements MigrationInterface {
  name = 'AddPermissionCodeAndRoleSystem1795462692795';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "permissions"
            ADD "code" character varying(64) NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "permissions"
            ADD "app_service" character varying(32) NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "roles"
            ADD "is_system" boolean NOT NULL DEFAULT false
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_permissions_code" ON "permissions" ("code")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."uq_permissions_code"
        `);
    await queryRunner.query(`
            ALTER TABLE "roles" DROP COLUMN "is_system"
        `);
    await queryRunner.query(`
            ALTER TABLE "permissions" DROP COLUMN "app_service"
        `);
    await queryRunner.query(`
            ALTER TABLE "permissions" DROP COLUMN "code"
        `);
  }
}
