import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserAvatarUrl1798133160000 implements MigrationInterface {
  name = 'AddUserAvatarUrl1798133160000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "users"
            ADD "avatar_url" character varying(500)
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "users" DROP COLUMN "avatar_url"
        `);
  }
}
