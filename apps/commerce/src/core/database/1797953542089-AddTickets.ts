import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTickets1797953542089 implements MigrationInterface {
  name = 'AddTickets1797953542089';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TABLE "ticket_sessions" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "event_name" character varying(255) NOT NULL,
                "name" character varying(255) NOT NULL,
                "short_name" character varying(50) NOT NULL,
                "venue" character varying(255) NOT NULL,
                "gate" character varying(50) NOT NULL,
                "doors_open_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "starts_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "is_on_sale" boolean NOT NULL DEFAULT true,
                CONSTRAINT "PK_44a86ad0218582eda2ae5f4d1bf" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_ticket_sessions_starts_at" ON "ticket_sessions" ("starts_at")
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."ticket_zones_code_enum" AS ENUM('VIP', 'A', 'B', 'C')
        `);
    await queryRunner.query(`
            CREATE TABLE "ticket_zones" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "session_id" integer NOT NULL,
                "code" "public"."ticket_zones_code_enum" NOT NULL,
                "name" character varying(50) NOT NULL,
                "note" character varying(255) NOT NULL DEFAULT '',
                "price" integer NOT NULL,
                "seat_rows" integer NOT NULL DEFAULT '0',
                "capacity" integer NOT NULL,
                "available" integer NOT NULL,
                CONSTRAINT "PK_f55bbd32cacf59cb17ad31d669e" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_ticket_zones_session_code" ON "ticket_zones" ("session_id", "code")
        `);
    await queryRunner.query(`
            CREATE TABLE "tickets" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "order_id" integer NOT NULL,
                "zone_id" integer NOT NULL,
                "seat" character varying(4),
                "code" character varying(32) NOT NULL,
                "used_at" TIMESTAMP WITH TIME ZONE,
                CONSTRAINT "PK_343bc942ae261cf7a1377f48fd0" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_tickets_order_id" ON "tickets" ("order_id")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_tickets_zone_seat" ON "tickets" ("zone_id", "seat")
            WHERE "deleted_at" IS NULL
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_tickets_code" ON "tickets" ("code")
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."ticket_orders_status_enum" AS ENUM(
                'PENDING_PAYMENT',
                'PAID',
                'CANCELLED',
                'REFUND_PENDING',
                'REFUNDED'
            )
        `);
    await queryRunner.query(`
            CREATE TYPE "public"."ticket_orders_cancelled_by_enum" AS ENUM('USER', 'ADMIN', 'SYSTEM')
        `);
    await queryRunner.query(`
            CREATE TABLE "ticket_orders" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "code" character varying(16) NOT NULL,
                "user_id" character varying(64) NOT NULL,
                "zone_id" integer NOT NULL,
                "status" "public"."ticket_orders_status_enum" NOT NULL DEFAULT 'PENDING_PAYMENT',
                "quantity" integer NOT NULL,
                "unit_price" integer NOT NULL,
                "service_fee" integer NOT NULL,
                "total" integer NOT NULL,
                "idempotency_key" character varying(64) NOT NULL,
                "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
                "paid_at" TIMESTAMP WITH TIME ZONE,
                "cancelled_at" TIMESTAMP WITH TIME ZONE,
                "cancelled_by" "public"."ticket_orders_cancelled_by_enum",
                "cancel_reason" character varying(500),
                "refunded_at" TIMESTAMP WITH TIME ZONE,
                "refund_note" character varying(500),
                CONSTRAINT "PK_93e89df68238450a09c500c2c84" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_ticket_orders_status_expires_at" ON "ticket_orders" ("status", "expires_at")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_ticket_orders_user_pending" ON "ticket_orders" ("user_id")
            WHERE "status" = 'PENDING_PAYMENT'
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_ticket_orders_user_idempotency_key" ON "ticket_orders" ("user_id", "idempotency_key")
        `);
    await queryRunner.query(`
            CREATE UNIQUE INDEX "uq_ticket_orders_code" ON "ticket_orders" ("code")
        `);
    await queryRunner.query(`
            ALTER TABLE "payments"
            ADD "ticket_order_id" integer
        `);
    await queryRunner.query(`
            ALTER TABLE "payments" DROP CONSTRAINT "fk_payments_order"
        `);
    await queryRunner.query(`
            ALTER TABLE "payments"
            ALTER COLUMN "order_id" DROP NOT NULL
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_payments_ticket_order_id" ON "payments" ("ticket_order_id")
        `);
    await queryRunner.query(`
            ALTER TABLE "ticket_zones"
            ADD CONSTRAINT "fk_ticket_zones_session" FOREIGN KEY ("session_id") REFERENCES "ticket_sessions"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "tickets"
            ADD CONSTRAINT "fk_tickets_order" FOREIGN KEY ("order_id") REFERENCES "ticket_orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "tickets"
            ADD CONSTRAINT "fk_tickets_zone" FOREIGN KEY ("zone_id") REFERENCES "ticket_zones"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "ticket_orders"
            ADD CONSTRAINT "fk_ticket_orders_zone" FOREIGN KEY ("zone_id") REFERENCES "ticket_zones"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "payments"
            ADD CONSTRAINT "fk_payments_order" FOREIGN KEY ("order_id") REFERENCES "shop_orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "payments"
            ADD CONSTRAINT "fk_payments_ticket_order" FOREIGN KEY ("ticket_order_id") REFERENCES "ticket_orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            ALTER TABLE "payments" DROP CONSTRAINT "fk_payments_ticket_order"
        `);
    await queryRunner.query(`
            ALTER TABLE "payments" DROP CONSTRAINT "fk_payments_order"
        `);
    await queryRunner.query(`
            ALTER TABLE "ticket_orders" DROP CONSTRAINT "fk_ticket_orders_zone"
        `);
    await queryRunner.query(`
            ALTER TABLE "tickets" DROP CONSTRAINT "fk_tickets_zone"
        `);
    await queryRunner.query(`
            ALTER TABLE "tickets" DROP CONSTRAINT "fk_tickets_order"
        `);
    await queryRunner.query(`
            ALTER TABLE "ticket_zones" DROP CONSTRAINT "fk_ticket_zones_session"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_payments_ticket_order_id"
        `);
    await queryRunner.query(`
            ALTER TABLE "payments"
            ALTER COLUMN "order_id"
            SET NOT NULL
        `);
    await queryRunner.query(`
            ALTER TABLE "payments"
            ADD CONSTRAINT "fk_payments_order" FOREIGN KEY ("order_id") REFERENCES "shop_orders"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
        `);
    await queryRunner.query(`
            ALTER TABLE "payments" DROP COLUMN "ticket_order_id"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_ticket_orders_code"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_ticket_orders_user_idempotency_key"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_ticket_orders_user_pending"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_ticket_orders_status_expires_at"
        `);
    await queryRunner.query(`
            DROP TABLE "ticket_orders"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."ticket_orders_cancelled_by_enum"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."ticket_orders_status_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_tickets_code"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_tickets_zone_seat"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_tickets_order_id"
        `);
    await queryRunner.query(`
            DROP TABLE "tickets"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."uq_ticket_zones_session_code"
        `);
    await queryRunner.query(`
            DROP TABLE "ticket_zones"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."ticket_zones_code_enum"
        `);
    await queryRunner.query(`
            DROP INDEX "public"."idx_ticket_sessions_starts_at"
        `);
    await queryRunner.query(`
            DROP TABLE "ticket_sessions"
        `);
  }
}
