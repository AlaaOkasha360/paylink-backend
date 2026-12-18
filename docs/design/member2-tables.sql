-- SUPERSEDED: the tables now come from the shared migration, completed by
-- src/lib/db/migrations/1734500000000-PaymentProcessingColumns.ts. Kept as a design note.
-- Tables of Payment Processing, following the Phase 1 ER diagram.
-- Added to the diagram: request_hash, biller_code, payment_status_logs.seq.
-- The idempotency key is unique per account, not globally (requirements: key scoped to the customer).
-- Member 1 copies this into the initial migration and adds the foreign keys.
CREATE TABLE payments (
  id                uuid PRIMARY KEY,
  payment_reference varchar NOT NULL UNIQUE,
  idempotency_key   varchar NOT NULL,
  request_hash      varchar NOT NULL,
  account_id        uuid NOT NULL,
  wallet_id         uuid NOT NULL,
  biller_id         uuid NOT NULL,
  biller_code       varchar NOT NULL,
  service_id        uuid NOT NULL,
  agent_id          uuid,
  bill_identifier   varchar NOT NULL,
  bill_amount       numeric(14,2) NOT NULL CHECK (bill_amount > 0),
  service_fee       numeric(14,2) NOT NULL CHECK (service_fee >= 0),
  total_amount      numeric(14,2) NOT NULL CHECK (total_amount = bill_amount + service_fee),
  status            varchar NOT NULL,
  failure_reason    varchar,
  retry_count       int NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL,
  CONSTRAINT uq_payments_idempotency UNIQUE (account_id, idempotency_key),
  CONSTRAINT chk_payments_status CHECK (status IN (
    'INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'COMPLETED',
    'FAILED', 'UNKNOWN', 'REJECTED', 'REFUNDED'))
);
CREATE INDEX idx_payments_account_created ON payments (account_id, created_at);
CREATE INDEX idx_payments_biller_created ON payments (biller_code, created_at);

CREATE TABLE payment_status_logs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq           bigserial NOT NULL,
  payment_id    uuid NOT NULL REFERENCES payments(id),
  from_status   varchar,
  to_status     varchar NOT NULL,
  trigger_event varchar NOT NULL,
  reason        text,
  created_at    timestamptz NOT NULL
);
CREATE INDEX idx_payment_status_logs_payment ON payment_status_logs (payment_id);
