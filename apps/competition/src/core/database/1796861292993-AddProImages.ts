import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddProImages1796861292993 implements MigrationInterface {
  name = 'AddProImages1796861292993';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "pro_events"
            ADD "poster_url" character varying(500)
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_fighters"
            ADD "photo_url" character varying(500)
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "pro_fighters" DROP COLUMN "photo_url"
        `);
    await queryRunner.query(`
            ALTER TABLE "pro_events" DROP COLUMN "poster_url"
        `);
  }
}
