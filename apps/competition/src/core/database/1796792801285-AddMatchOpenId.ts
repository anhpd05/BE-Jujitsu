import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMatchOpenId1796792801285 implements MigrationInterface {
  name = 'AddMatchOpenId1796792801285';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "matches"
            ADD "open_id" character varying(64)
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "matches" DROP COLUMN "open_id"
        `);
  }
}
