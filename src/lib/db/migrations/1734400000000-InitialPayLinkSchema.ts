import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Initial PayLink schema migration creating all 12 core relational tables
 * defined in docs/design/er-diagram.mmd (with notifications aligned to
 * NotificationEntity). All monetary columns use exact NUMERIC(14,2).
 */
export class InitialPayLinkSchema1734400000000 implements MigrationInterface {
  name = 'InitialPayLinkSchema1734400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);

    await queryRunner.query(`
      CREATE TABLE "accounts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "customer_id" varchar(100) NOT NULL,
        "full_name" varchar(255) NOT NULL,
        "email" varchar(255) NOT NULL,
        "phone" varchar(30) NOT NULL,
        "locale" varchar(2) NOT NULL DEFAULT 'en',
        "account_type" varchar(20) NOT NULL DEFAULT 'CUSTOMER',
        "verification_level" varchar(20) NOT NULL DEFAULT 'BASIC',
        "status" varchar(20) NOT NULL DEFAULT 'ACTIVE',
        "daily_limit" numeric(14,2) NOT NULL DEFAULT 5000.00,
        "blocked_until" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_accounts_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_accounts_customer_id" UNIQUE ("customer_id"),
        CONSTRAINT "UQ_accounts_email" UNIQUE ("email")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "wallets" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "account_id" uuid NOT NULL,
        "currency" varchar(3) NOT NULL DEFAULT 'EGP',
        "available_balance" numeric(14,2) NOT NULL DEFAULT 0.00,
        "held_balance" numeric(14,2) NOT NULL DEFAULT 0.00,
        "version" integer NOT NULL DEFAULT 1,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_wallets_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_wallets_account_id" UNIQUE ("account_id"),
        CONSTRAINT "CHK_wallets_available_non_negative" CHECK ("available_balance" >= 0),
        CONSTRAINT "CHK_wallets_held_non_negative" CHECK ("held_balance" >= 0),
        CONSTRAINT "FK_wallets_account" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "ledger_entries" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "wallet_id" uuid NOT NULL,
        "entry_type" varchar(30) NOT NULL,
        "balance_type" varchar(20) NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "reference_id" varchar(100) NOT NULL,
        "description" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_ledger_entries_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_ledger_entries_wallet" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_ledger_entries_wallet_created" ON "ledger_entries" ("wallet_id", "created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ledger_entries_reference_id" ON "ledger_entries" ("reference_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "billers" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" varchar(150) NOT NULL,
        "code" varchar(50) NOT NULL,
        "protocol" varchar(30) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'ACTIVE',
        "timeout_seconds" integer NOT NULL DEFAULT 10,
        "is_enabled" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_billers_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_billers_code" UNIQUE ("code")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "biller_services" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "biller_id" uuid NOT NULL,
        "service_name" varchar(150) NOT NULL,
        "service_type" varchar(30) NOT NULL,
        "min_amount" numeric(14,2) NOT NULL DEFAULT 5.00,
        "max_amount" numeric(14,2) NOT NULL DEFAULT 10000.00,
        "required_fields" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "is_enabled" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_biller_services_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_biller_services_biller" FOREIGN KEY ("biller_id") REFERENCES "billers"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_biller_services_biller_id" ON "biller_services" ("biller_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "fee_configurations" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "service_type" varchar(30) NOT NULL,
        "fee_model" varchar(30) NOT NULL,
        "fixed_amount" numeric(14,2) NULL,
        "percentage_rate" numeric(8,4) NULL,
        "minimum_fee" numeric(14,2) NULL,
        "tier_threshold" numeric(14,2) NULL,
        "tier_low_fee" numeric(14,2) NULL,
        "tier_high_fee" numeric(14,2) NULL,
        "is_promo_active" boolean NOT NULL DEFAULT false,
        "promo_biller_id" uuid NULL,
        "promo_start_date" date NULL,
        "promo_end_date" date NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_fee_configurations_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_fee_configurations_service_type" UNIQUE ("service_type"),
        CONSTRAINT "FK_fee_configurations_promo_biller" FOREIGN KEY ("promo_biller_id") REFERENCES "billers"("id") ON DELETE SET NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "payments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "payment_reference" varchar(100) NOT NULL,
        "idempotency_key" varchar(150) NOT NULL,
        "idempotency_payload_hash" varchar(64) NULL,
        "account_id" uuid NOT NULL,
        "wallet_id" uuid NOT NULL,
        "biller_id" uuid NOT NULL,
        "service_id" uuid NOT NULL,
        "agent_id" uuid NULL,
        "bill_identifier" varchar(150) NOT NULL,
        "bill_amount" numeric(14,2) NOT NULL,
        "service_fee" numeric(14,2) NOT NULL,
        "total_amount" numeric(14,2) NOT NULL,
        "status" varchar(30) NOT NULL,
        "failure_reason" text NULL,
        "retry_count" integer NOT NULL DEFAULT 0,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payments_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_payments_reference" UNIQUE ("payment_reference"),
        CONSTRAINT "UQ_payments_account_idempotency" UNIQUE ("account_id", "idempotency_key"),
        CONSTRAINT "FK_payments_account" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_payments_wallet" FOREIGN KEY ("wallet_id") REFERENCES "wallets"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_payments_biller" FOREIGN KEY ("biller_id") REFERENCES "billers"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_payments_service" FOREIGN KEY ("service_id") REFERENCES "biller_services"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_payments_agent" FOREIGN KEY ("agent_id") REFERENCES "accounts"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_payments_status_created" ON "payments" ("status", "created_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "payment_status_logs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "payment_id" uuid NOT NULL,
        "from_status" varchar(30) NULL,
        "to_status" varchar(30) NOT NULL,
        "trigger_event" varchar(80) NOT NULL,
        "reason" text NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payment_status_logs_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_payment_status_logs_payment" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_payment_status_logs_payment_created" ON "payment_status_logs" ("payment_id", "created_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "commissions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "payment_id" uuid NOT NULL,
        "agent_id" uuid NOT NULL,
        "fee_amount" numeric(14,2) NOT NULL,
        "commission_rate" numeric(6,4) NOT NULL DEFAULT 0.4000,
        "commission_amount" numeric(14,2) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "credited_at" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_commissions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_commissions_payment_id" UNIQUE ("payment_id"),
        CONSTRAINT "FK_commissions_payment" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_commissions_agent" FOREIGN KEY ("agent_id") REFERENCES "accounts"("id") ON DELETE RESTRICT
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "notifications" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "payment_reference" varchar(100) NOT NULL,
        "account_id" uuid NOT NULL,
        "channel" varchar(10) NOT NULL,
        "recipient" varchar(255) NULL,
        "locale" varchar(2) NULL,
        "body" text NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "attempts" integer NOT NULL DEFAULT 0,
        "last_error" text NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_notifications_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_payment_reference" ON "notifications" ("payment_reference")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_notifications_account_id" ON "notifications" ("account_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE "audit_logs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "actor_id" varchar(100) NOT NULL,
        "actor_type" varchar(20) NOT NULL,
        "action" varchar(80) NOT NULL,
        "entity_type" varchar(50) NOT NULL,
        "entity_id" varchar(100) NOT NULL,
        "before_state" jsonb NULL,
        "after_state" jsonb NULL,
        "reason" text NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_audit_logs_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_entity" ON "audit_logs" ("entity_type", "entity_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_created_at" ON "audit_logs" ("created_at")`,
    );

    await queryRunner.query(`
      CREATE TABLE "settlement_records" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "biller_id" uuid NOT NULL,
        "settlement_date" date NOT NULL,
        "payment_reference" varchar(100) NOT NULL,
        "settlement_amount" numeric(14,2) NOT NULL,
        "biller_status" varchar(30) NOT NULL,
        "discrepancy_type" varchar(40) NOT NULL,
        "processed_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_settlement_records_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_settlement_biller_date_ref" UNIQUE ("biller_id", "settlement_date", "payment_reference"),
        CONSTRAINT "FK_settlement_records_biller" FOREIGN KEY ("biller_id") REFERENCES "billers"("id") ON DELETE RESTRICT
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "settlement_records"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "audit_logs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "notifications"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "commissions"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "payment_status_logs"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "payments"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "fee_configurations"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "biller_services"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "billers"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "ledger_entries"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "wallets"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "accounts"`);
  }
}
