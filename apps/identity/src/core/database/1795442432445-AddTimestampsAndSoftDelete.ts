import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTimestampsAndSoftDelete1795442432445 implements MigrationInterface {
  name = 'AddTimestampsAndSoftDelete1795442432445';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "permissions"
            ADD "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        `);
    await queryRunner.query(`
            ALTER TABLE "permissions"
            ADD "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        `);
    await queryRunner.query(`
            ALTER TABLE "permissions"
            ADD "deleted_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "roles"
            ADD "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        `);
    await queryRunner.query(`
            ALTER TABLE "roles"
            ADD "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        `);
    await queryRunner.query(`
            ALTER TABLE "roles"
            ADD "deleted_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "admins"
            ADD "deleted_at" TIMESTAMP WITH TIME ZONE
        `);
    await queryRunner.query(`
            ALTER TABLE "users"
            ADD "deleted_at" TIMESTAMP WITH TIME ZONE
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "users" DROP COLUMN "deleted_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "admins" DROP COLUMN "deleted_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "roles" DROP COLUMN "deleted_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "roles" DROP COLUMN "updated_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "roles" DROP COLUMN "created_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "permissions" DROP COLUMN "deleted_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "permissions" DROP COLUMN "updated_at"
        `);
    await queryRunner.query(`
            ALTER TABLE "permissions" DROP COLUMN "created_at"
        `);
  }
}
