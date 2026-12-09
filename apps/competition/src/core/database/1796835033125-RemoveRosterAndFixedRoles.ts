import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveRosterAndFixedRoles1796835033125 implements MigrationInterface {
  name = 'RemoveRosterAndFixedRoles1796835033125';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "match_seats" DROP COLUMN "approved_at"
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "match_seats"
            ADD "approved_at" TIMESTAMP WITH TIME ZONE
        `);
  }
}
