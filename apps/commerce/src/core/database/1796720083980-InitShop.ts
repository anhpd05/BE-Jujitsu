import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitShop1796720083980 implements MigrationInterface {
  name = 'InitShop1796720083980';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."products_tag_enum" AS ENUM('HOT', 'POPULAR', 'NEW')
        `);
    await queryRunner.query(`
            CREATE TABLE "products" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "name" character varying(255) NOT NULL,
                "description" text NOT NULL DEFAULT '',
                "specs" jsonb NOT NULL DEFAULT '[]',
                "image_url" character varying(500),
                "images" jsonb NOT NULL DEFAULT '[]',
                "default_price" integer NOT NULL,
                "display_price" integer,
                "option_label" character varying(50) NOT NULL DEFAULT 'Size',
                "tag" "public"."products_tag_enum",
                "total_sold" integer NOT NULL DEFAULT '0',
                "view_count" integer NOT NULL DEFAULT '0',
                "is_active" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_0806c755e0aca124e67c0cf6d7d" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "product_variants" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "product_id" integer NOT NULL,
                "name" character varying(100) NOT NULL,
                "price" integer NOT NULL,
                "display_price" integer,
                "stock" integer NOT NULL DEFAULT '0',
                "sold" integer NOT NULL DEFAULT '0',
                "is_active" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_281e3f2c55652d6a22c0aa59fd7" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_product_variants_product_id" ON "product_variants" ("product_id")
        `);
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
            CREATE TYPE "public"."shop_orders_status_enum" AS ENUM(
                'PENDING_PAYMENT',
                'PAID',
                'APPROVED',
                'SHIPPING',
                'DELIVERED',
                'COMPLETED',
                'CANCELLED',
                'REFUND_PENDING',
                'REFUNDED'
            )
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."shop_orders_cancelled_by_enum" AS ENUM('USER', 'ADMIN', 'SYSTEM')
        `);
    await queryRunner.query(`
            CREATE TABLE "shop_orders" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "code" character varying(16) NOT NULL,
                "user_id" character varying(64) NOT NULL,
                "status" "public"."shop_orders_status_enum" NOT NULL DEFAULT 'PENDING_PAYMENT',
                "items_total" integer NOT NULL,
                "shipping_fee" integer NOT NULL,
                "total" integer NOT NULL,
                "delivery_info" jsonb NOT NULL,
                "idempotency_key" character varying(64) NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "paid_at" TIMESTAMP WITH TIME ZONE,
                "approved_at" TIMESTAMP WITH TIME ZONE,
                "shipped_at" TIMESTAMP WITH TIME ZONE,
                "delivered_at" TIMESTAMP WITH TIME ZONE,
                "completed_at" TIMESTAMP WITH TIME ZONE,
                "cancelled_at" TIMESTAMP WITH TIME ZONE,
                "cancelled_by" "public"."shop_orders_cancelled_by_enum",
                "cancel_reason" character varying(500),
                "shipping_note" character varying(500),
                "refunded_at" TIMESTAMP WITH TIME ZONE,
                "refund_note" character varying(500),
                CONSTRAINT "PK_144b24698d178764ea5bb26da3b" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_shop_orders_status_expires_at" ON "shop_orders" ("status", "expires_at")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_shop_orders_user_idempotency_key" ON "shop_orders" ("user_id", "idempotency_key")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_shop_orders_code" ON "shop_orders" ("code")
        `);
    await queryRunner.query(`
            CREATE TABLE "shop_order_items" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "order_id" integer NOT NULL,
                "variant_id" integer NOT NULL,
                "product_name" character varying(255) NOT NULL,
                "variant_name" character varying(100) NOT NULL,
                "unit_price" integer NOT NULL,
                "quantity" integer NOT NULL,
                CONSTRAINT "PK_68c7b32b4fd763448b46e4f447f" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_shop_order_items_order_id" ON "shop_order_items" ("order_id")
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."payments_provider_enum" AS ENUM('SEPAY')
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."payments_result_enum" AS ENUM(
                'APPLIED',
                'LATE_REFUND_REQUIRED',
                'AMOUNT_MISMATCH'
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "payments" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "order_id" integer NOT NULL,
                "provider" "public"."payments_provider_enum" NOT NULL DEFAULT 'SEPAY',
                "provider_transaction_id" character varying(64) NOT NULL,
                "payment_method" character varying(32),
                "amount" integer NOT NULL,
                "result" "public"."payments_result_enum" NOT NULL,
                "raw_payload" jsonb NOT NULL,
                CONSTRAINT "PK_197ab7af18c93fbb0c9b28b4a59" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_payments_order_id" ON "payments" ("order_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_payments_provider_transaction" ON "payments" ("provider", "provider_transaction_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "product_variants"
            ADD CONSTRAINT "fk_product_variants_product" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "cart_items"
            ADD CONSTRAINT "fk_cart_items_variant" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "shop_order_items"
            ADD CONSTRAINT "fk_shop_order_items_order" FOREIGN KEY ("order_id") REFERENCES "shop_orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "shop_order_items"
            ADD CONSTRAINT "fk_shop_order_items_variant" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "payments"
            ADD CONSTRAINT "fk_payments_order" FOREIGN KEY ("order_id") REFERENCES "shop_orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "payments" DROP CONSTRAINT "fk_payments_order"
        `);
    await queryRunner.query(`
            ALTER TABLE "shop_order_items" DROP CONSTRAINT "fk_shop_order_items_variant"
        `);
    await queryRunner.query(`
            ALTER TABLE "shop_order_items" DROP CONSTRAINT "fk_shop_order_items_order"
        `);
    await queryRunner.query(`
            ALTER TABLE "cart_items" DROP CONSTRAINT "fk_cart_items_variant"
        `);
    await queryRunner.query(`
            ALTER TABLE "product_variants" DROP CONSTRAINT "fk_product_variants_product"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_payments_provider_transaction"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_payments_order_id"
        `);
    await queryRunner.query(`
            DROP TABLE "payments"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."payments_result_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."payments_provider_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_shop_order_items_order_id"
        `);
    await queryRunner.query(`
            DROP TABLE "shop_order_items"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_shop_orders_code"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_shop_orders_user_idempotency_key"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_shop_orders_status_expires_at"
        `);
    await queryRunner.query(`
            DROP TABLE "shop_orders"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."shop_orders_cancelled_by_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."shop_orders_status_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_cart_items_user_variant"
        `);
    await queryRunner.query(`
            DROP TABLE "cart_items"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_product_variants_product_id"
        `);
    await queryRunner.query(`
            DROP TABLE "product_variants"
        `);
    await queryRunner.query(`
            DROP TABLE "products"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."products_tag_enum"
        `);
  }
}
