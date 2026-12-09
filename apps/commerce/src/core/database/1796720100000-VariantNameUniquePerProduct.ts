import { MigrationInterface, QueryRunner } from 'typeorm';

// Viết tay (ngoại lệ của rules/doi-schema-db.md): index theo biểu thức lower(...) decorator không khai được.
// Tên biến thể không trùng trong cùng sản phẩm, không phân biệt hoa thường ("m" và "M" là một), chỉ xét biến thể chưa xóa.
export class VariantNameUniquePerProduct1796720100000 implements MigrationInterface {
  name = 'VariantNameUniquePerProduct1796720100000';

  // Tạo index unique (product_id, lower(name)) cho biến thể chưa xóa mềm.
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_product_variants_product_name_ci" ON "product_variants" ("product_id", lower("name"))
      WHERE "deleted_at" IS NULL
    `);
  }

  // Bỏ index.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."uq_product_variants_product_name_ci"`,
    );
  }
}
