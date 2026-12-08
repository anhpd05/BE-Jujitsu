import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveDrawAndNoContest1796745838094 implements MigrationInterface {
  name = 'RemoveDrawAndNoContest1796745838094';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TYPE "public"."matches_win_corner_enum"
            RENAME TO "matches_win_corner_enum_old"
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."matches_win_corner_enum" AS ENUM('RED', 'BLUE')
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ALTER COLUMN "win_corner" TYPE "public"."matches_win_corner_enum" USING "win_corner"::"text"::"public"."matches_win_corner_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."matches_win_corner_enum_old"
        `);
    await queryRunner.query(`
            ALTER TYPE "public"."matches_result_type_enum"
            RENAME TO "matches_result_type_enum_old"
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."matches_result_type_enum" AS ENUM(
                'KO',
                'TKO',
                'SUBMISSION',
                'DECISION',
                'WALKOVER'
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ALTER COLUMN "result_type" TYPE "public"."matches_result_type_enum" USING "result_type"::"text"::"public"."matches_result_type_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."matches_result_type_enum_old"
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."matches_result_type_enum_old" AS ENUM(
                'KO',
                'TKO',
                'SUBMISSION',
                'DECISION',
                'DRAW',
                'NC',
                'WALKOVER'
            )
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ALTER COLUMN "result_type" TYPE "public"."matches_result_type_enum_old" USING "result_type"::"text"::"public"."matches_result_type_enum_old"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."matches_result_type_enum"
        `);
    await queryRunner.query(`
            ALTER TYPE "public"."matches_result_type_enum_old"
            RENAME TO "matches_result_type_enum"
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."matches_win_corner_enum_old" AS ENUM('RED', 'BLUE', 'DRAW')
        `);
    await queryRunner.query(`
            ALTER TABLE "matches"
            ALTER COLUMN "win_corner" TYPE "public"."matches_win_corner_enum_old" USING "win_corner"::"text"::"public"."matches_win_corner_enum_old"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."matches_win_corner_enum"
        `);
    await queryRunner.query(`
            ALTER TYPE "public"."matches_win_corner_enum_old"
            RENAME TO "matches_win_corner_enum"
        `);
  }
}
