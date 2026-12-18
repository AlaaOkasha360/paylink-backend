import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Completes the payments tables of the initial schema with what Payment Processing needs:
 * the biller code (events and reports), an ordering number for the status log,
 * indexes for the fraud queries, and checks on status and total.
 */
export class PaymentProcessingColumns1734500000000 implements MigrationInterface {
  name = 'PaymentProcessingColumns1734500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payments" ADD COLUMN "biller_code" varchar(50)`);
    await queryRunner.query(
      `UPDATE "payments" p SET "biller_code" = b."code" FROM "billers" b WHERE b."id" = p."biller_id"`,
    );
    await queryRunner.query(`ALTER TABLE "payments" ALTER COLUMN "biller_code" SET NOT NULL`);
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "CHK_payments_status" CHECK ("status" IN
        ('INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'COMPLETED', 'FAILED', 'UNKNOWN', 'REJECTED', 'REFUNDED'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "CHK_payments_total" CHECK ("total_amount" = "bill_amount" + "service_fee")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_payments_account_created" ON "payments" ("account_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_payments_biller_created" ON "payments" ("biller_code", "created_at")`,
    );

    await queryRunner.query(`ALTER TABLE "payment_status_logs" ADD COLUMN "seq" bigserial NOT NULL`);
    await queryRunner.query(
      `CREATE INDEX "IDX_payment_status_logs_payment_seq" ON "payment_status_logs" ("payment_id", "seq")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_payment_status_logs_payment_seq"`);
    await queryRunner.query(`ALTER TABLE "payment_status_logs" DROP COLUMN "seq"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_payments_biller_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_payments_account_created"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "CHK_payments_total"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "CHK_payments_status"`);
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "biller_code"`);
  }
}
