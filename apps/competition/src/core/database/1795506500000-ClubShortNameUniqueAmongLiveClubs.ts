import { MigrationInterface, QueryRunner } from 'typeorm';

// Viết tay (ngoại lệ của rules/doi-schema-db.md): index theo biểu thức lower(...) decorator không khai được.
// Tên viết tắt CLB chỉ phải khác nhau giữa các CLB chưa xóa mềm, để xóa CLB rồi tạo lại cùng tên viết tắt không bị 409.
export class ClubShortNameUniqueAmongLiveClubs1795506500000 implements MigrationInterface {
  name = 'ClubShortNameUniqueAmongLiveClubs1795506500000';

  // Thay index cũ (chỉ bỏ qua tên rỗng) bằng index bỏ qua cả CLB đã xóa mềm.
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."uq_clubs_short_name_ci"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_clubs_short_name_ci" ON "clubs" (lower("short_name"))
      WHERE "short_name" <> '' AND "deleted_at" IS NULL
    `);
  }

  // Trả về index cũ (tên viết tắt không trùng kể cả CLB đã xóa mềm).
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."uq_clubs_short_name_ci"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_clubs_short_name_ci" ON "clubs" (lower("short_name"))
      WHERE "short_name" <> ''
    `);
  }
}
