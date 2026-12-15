import { Injectable } from '@nestjs/common';
import { Between } from 'typeorm';
import { TransactionRunner } from '../../../lib/db/transaction-runner';
import { Money } from '../../../lib/utils/money';
import { PaymentStatusLog } from '../model/payment-status-log.entity';
import { Payment } from '../model/payment.entity';
import {
  Activity,
  ActivityQuery,
  DuplicatePaymentError,
  NewStatusLog,
  PaymentRepository,
  SPENDING_STATUSES,
} from './payment.repository';

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class TypeOrmPaymentRepository extends PaymentRepository {
  constructor(private readonly transaction: TransactionRunner) {
    super();
  }

  async insert(payment: Payment): Promise<void> {
    const manager = this.transaction.manager();
    try {
      await manager.insert(Payment, payment);
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
        throw new DuplicatePaymentError();
      }
      throw error;
    }
    await manager.insert(PaymentStatusLog, {
      paymentId: payment.id,
      fromStatus: null,
      toStatus: payment.status,
      triggerEvent: 'SYSTEM',
      reason: null,
      createdAt: payment.createdAt,
    });
  }

  findByIdempotencyKey(accountId: string, idempotencyKey: string) {
    return this.transaction
      .manager()
      .findOneBy(Payment, { accountId, idempotencyKey });
  }

  findByReference(paymentReference: string) {
    return this.transaction.manager().findOneBy(Payment, { paymentReference });
  }

  findByReferenceForUpdate(paymentReference: string) {
    return this.transaction.manager().findOne(Payment, {
      where: { paymentReference },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async saveStatus(payment: Payment, log: NewStatusLog): Promise<void> {
    const manager = this.transaction.manager();
    const { status, failureReason, updatedAt } = payment;
    await manager.update(
      Payment,
      { id: payment.id },
      { status, failureReason, updatedAt },
    );
    await manager.insert(PaymentStatusLog, log);
  }

  history(paymentId: string) {
    return this.transaction
      .manager()
      .find(PaymentStatusLog, { where: { paymentId }, order: { seq: 'ASC' } });
  }

  listByAccount(accountId: string, limit: number, offset: number) {
    return this.transaction.manager().find(Payment, {
      where: { accountId },
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });
  }

  listByBiller(billerCode: string, from: Date, to: Date) {
    return this.transaction
      .manager()
      .findBy(Payment, { billerCode, createdAt: Between(from, to) });
  }

  async activity(query: ActivityQuery): Promise<Activity> {
    const { accountId, dayStart, windowStart, blockStart } = query;
    const rows: Array<{
      spent_today: string;
      payments_in_window: number;
      velocity_blocked_at: Date | null;
    }> = await this.transaction.manager().query(
      `SELECT
         COALESCE(SUM(total_amount) FILTER (WHERE created_at >= $2 AND status = ANY($5)), 0)
           ::numeric(14,2)::text AS spent_today,
         COUNT(*) FILTER (
           WHERE created_at > $3 AND status <> 'INITIATED'
             AND failure_reason IS DISTINCT FROM 'ACCOUNT_BLOCKED')::int AS payments_in_window,
         MAX(created_at) FILTER (
           WHERE failure_reason = 'VELOCITY_EXCEEDED' AND created_at > $4) AS velocity_blocked_at
       FROM payments
       WHERE account_id = $1
         AND created_at >= LEAST($2::timestamptz, $3::timestamptz, $4::timestamptz)`,
      [accountId, dayStart, windowStart, blockStart, SPENDING_STATUSES],
    );
    const [row] = rows;
    return {
      spentToday: Money.fromDecimalString(row.spent_today),
      paymentsInWindow: row.payments_in_window,
      velocityBlockedAt: row.velocity_blocked_at,
    };
  }
}
