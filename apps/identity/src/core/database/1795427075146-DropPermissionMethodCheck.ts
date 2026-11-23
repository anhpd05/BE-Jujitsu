import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropPermissionMethodCheck1795427075146 implements MigrationInterface {
  name = 'DropPermissionMethodCheck1795427075146';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "permissions" DROP CONSTRAINT "chk_permissions_method"
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "permissions"
            ADD CONSTRAINT "chk_permissions_method" CHECK (
                    (
                        (method)::text = ANY (
                            (
                                ARRAY ['GET'::character varying, 'POST'::character varying, 'PUT'::character varying, 'PATCH'::character varying, 'DELETE'::character varying]
                            )::text []
                        )
                    )
                )
        `);
  }
}
