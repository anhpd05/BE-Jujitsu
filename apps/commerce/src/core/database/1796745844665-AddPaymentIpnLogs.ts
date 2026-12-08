import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPaymentIpnLogs1796745844665 implements MigrationInterface {
  name = 'AddPaymentIpnLogs1796745844665';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            CREATE TYPE "public"."payment_ipn_logs_outcome_enum" AS ENUM(
                'RECEIVED',
                'INVALID_SECRET',
                'ERROR',
                'IGNORED',
                'DUPLICATE',
                'ORDER_NOT_FOUND',
                'APPLIED',
                'LATE_REFUND_REQUIRED',
                'AMOUNT_MISMATCH'
            )
        `);
    await queryRunner.query(`
            CREATE TABLE "payment_ipn_logs" (
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                "deleted_at" TIMESTAMP WITH TIME ZONE,
                "id" SERIAL NOT NULL,
                "forwarded_for" character varying(255),
                "secret_valid" boolean NOT NULL,
                "notification_type" character varying(64),
                "order_code" character varying(64),
                "provider_transaction_id" character varying(64),
                "outcome" "public"."payment_ipn_logs_outcome_enum" NOT NULL DEFAULT 'RECEIVED',
                "error" character varying(500),
                "payload" jsonb,
                CONSTRAINT "PK_4ad4057e5eb13d28313b28b55fa" PRIMARY KEY ("id")
            )
        `);
    await queryRunner.query(`
            CREATE INDEX "idx_payment_ipn_logs_order_code" ON "payment_ipn_logs" ("order_code")
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
            DROP INDEX "public"."idx_payment_ipn_logs_order_code"
        `);
    await queryRunner.query(`
            DROP TABLE "payment_ipn_logs"
        `);
    await queryRunner.query(`
            DROP TYPE "public"."payment_ipn_logs_outcome_enum"
        `);
  }
}
