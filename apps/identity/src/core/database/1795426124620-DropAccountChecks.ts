import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropAccountChecks1795426124620 implements MigrationInterface {
  name = 'DropAccountChecks1795426124620';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "admins" DROP CONSTRAINT "ck_admins_status"
        `);
    await queryRunner.query(`
            ALTER TABLE "admins" DROP CONSTRAINT "ck_admins_id_prefix"
        `);
    await queryRunner.query(`
            ALTER TABLE "users" DROP CONSTRAINT "ck_users_status"
        `);
    await queryRunner.query(`
            ALTER TABLE "users" DROP CONSTRAINT "ck_users_id_prefix"
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "users"
            ADD CONSTRAINT "ck_users_id_prefix" CHECK (((id)::text ~~ 'us\\_%'::text))
        `);
    await queryRunner.query(`
            ALTER TABLE "users"
            ADD CONSTRAINT "ck_users_status" CHECK (
                    (
                        (status)::text = ANY (
                            (
                                ARRAY ['ACTIVE'::character varying, 'LOCKED'::character varying]
                            )::text []
                        )
                    )
                )
        `);
    await queryRunner.query(`
            ALTER TABLE "admins"
            ADD CONSTRAINT "ck_admins_id_prefix" CHECK (((id)::text ~~ 'ad\\_%'::text))
        `);
    await queryRunner.query(`
            ALTER TABLE "admins"
            ADD CONSTRAINT "ck_admins_status" CHECK (
                    (
                        (status)::text = ANY (
                            (
                                ARRAY ['ACTIVE'::character varying, 'LOCKED'::character varying]
                            )::text []
                        )
                    )
                )
        `);
  }
}
