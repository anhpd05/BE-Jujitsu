import { MigrationInterface, QueryRunner } from 'typeorm';

// Giỏ hàng của fan chuyển sang Redis (hash commerce:cart:<userId> ở redis-commerce, theo thiết kế của nhóm), nên bỏ bảng
// cart_items mà InitShop đã tạo. Viết tay vì migration:generate không sinh lệnh xóa bảng đã gỡ khỏi COMMERCE_ENTITIES.
// down() dựng lại đúng bảng cũ (rỗng: giỏ trong Redis không đổ ngược về được).
export class MoveCartToRedis1796800000000 implements MigrationInterface {
  name = 'MoveCartToRedis1796800000000';

  // Xóa bảng cart_items cùng khóa ngoại và index.
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "cart_items" DROP CONSTRAINT "fk_cart_items_variant"`,
    );
    await queryRunner.query(`DROP INDEX "public"."uq_cart_items_user_variant"`);
    await queryRunner.query(`DROP TABLE "cart_items"`);
  }

  // Dựng lại bảng cart_items như InitShop.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "cart_items" (
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        "id" SERIAL NOT NULL,
        "user_id" character varying(64) NOT NULL,
        "variant_id" integer NOT NULL,
        "quantity" integer NOT NULL,
        CONSTRAINT "PK_6fccf5ec03c172d27a28a82928b" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "uq_cart_items_user_variant" ON "cart_items" ("user_id", "variant_id")
      WHERE "deleted_at" IS NULL
    `);
    await queryRunner.query(`
      ALTER TABLE "cart_items"
      ADD CONSTRAINT "fk_cart_items_variant" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE NO ACTION
    `);
  }
}
