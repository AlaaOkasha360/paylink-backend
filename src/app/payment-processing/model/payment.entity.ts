import { Check, Column, Entity, PrimaryColumn, Unique } from 'typeorm';
import { moneyTransformer } from '../../../lib/db/money.transformer';
import { Money } from '../../../lib/utils/money';
import { PaymentStatus } from '../enum/payment-status.enum';

const money = { type: 'numeric', precision: 14, scale: 2, transformer: moneyTransformer } as const;

@Entity('payments')
@Check(
  'chk_payments_status',
  `status IN (${Object.values(PaymentStatus)
    .map((status) => `'${status}'`)
    .join(', ')})`,
)
@Unique('uq_payments_idempotency', ['accountId', 'idempotencyKey'])
export class Payment {
  @PrimaryColumn('uuid')
  id: string;

  @Column({ name: 'payment_reference', type: 'varchar', unique: true })
  paymentReference: string;

  @Column({ name: 'idempotency_key', type: 'varchar' })
  idempotencyKey: string;

  /** Hash of the request body: tells a retry apart from a different request. */
  @Column({ name: 'idempotency_payload_hash', type: 'varchar', length: 64 })
  requestHash: string;

  @Column({ name: 'account_id', type: 'uuid' })
  accountId: string;

  @Column({ name: 'wallet_id', type: 'uuid' })
  walletId: string;

  @Column({ name: 'biller_id', type: 'uuid' })
  billerId: string;

  @Column({ name: 'biller_code', type: 'varchar' })
  billerCode: string;

  @Column({ name: 'service_id', type: 'uuid' })
  serviceId: string;

  @Column({ name: 'agent_id', type: 'uuid', nullable: true })
  agentId: string | null;

  /** Meter number, phone number, and so on. */
  @Column({ name: 'bill_identifier', type: 'varchar' })
  billIdentifier: string;

  @Column({ name: 'bill_amount', ...money })
  billAmount: Money;

  @Column({ name: 'service_fee', ...money })
  serviceFee: Money;

  @Column({ name: 'total_amount', ...money })
  totalAmount: Money;

  @Column({ type: 'varchar' })
  status: PaymentStatus;

  @Column({ name: 'failure_reason', type: 'varchar', nullable: true })
  failureReason: string | null;

  /** Number of status queries already made for an Unknown payment (maximum 3). */
  @Column({ name: 'retry_count', type: 'int', default: 0 })
  retryCount: number;

  @Column({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
