import { Injectable } from '@nestjs/common';
import { Between } from 'typeorm';
import { TransactionRunner } from '../../../lib/db/transaction-runner';
import { Money } from '../../../lib/utils/money';
import type { FraudRejectionReason } from '../../fraud-checks/interface/fraud-checks.port';
import type { PaymentStatus } from '../enum/payment-status.enum';
import { PaymentStatusLog } from '../model/payment-status-log.entity';
import { Payment } from '../model/payment.entity';
import {
  Activity,
  ActivityQuery,
  ConcurrentStatusChangeError,
  DuplicatePaymentError,
  NewStatusLog,
  PaymentRepository,
  SPENDING_STATUSES,
  StatusUpdate,
} from './payment.repository';

const ACCOUNT_BLOCKED: FraudRejectionReason = 'ACCOUNT_BLOCKED';
const VELOCITY_EXCEEDED: FraudRejectionReason = 'VELOCITY_EXCEEDED';
const VELOCITY_BLOCKED: FraudRejectionReason = 'VELOCITY_BLOCKED';

@Injectable()
export class TypeOrmPaymentRepository extends PaymentRepository {
  constructor(private readonly transaction: TransactionRunner) {
    super();
  }

  insert(payment: Payment): Promise<void> {
    return this.transaction.run(async () => {
      const manager = this.transaction.manager();
      // ON CONFLICT DO NOTHING: a unique violation would abort the whole Postgres
      // transaction and the caller could no longer read the existing payment.
      const result = await manager
        .createQueryBuilder()
        .insert()
        .into(Payment)
        .values(payment)
        .orIgnore()
        .returning('id')
        .execute();
      if ((result.raw as unknown[]).length === 0) throw new DuplicatePaymentError();

      await manager.insert(PaymentStatusLog, {
        paymentId: payment.id,
        fromStatus: null,
        toStatus: payment.status,
        triggerEvent: 'SYSTEM',
        reason: null,
        createdAt: payment.createdAt,
      });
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

  saveStatus(payment: StatusUpdate, log: NewStatusLog): Promise<void> {
    return this.transaction.run(async () => {
      const manager = this.transaction.manager();
      const { status, failureReason, updatedAt } = payment;
      const result = await manager.update(
        Payment,
        { id: payment.id, status: log.fromStatus as PaymentStatus },
        { status, failureReason, updatedAt },
      );
      if (result.affected !== 1) throw new ConcurrentStatusChangeError();
      await manager.insert(PaymentStatusLog, log);
    });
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
             AND failure_reason IS DISTINCT FROM $6
             AND failure_reason IS DISTINCT FROM $8)::int AS payments_in_window,
         MAX(created_at) FILTER (
           WHERE failure_reason = $7 AND created_at > $4) AS velocity_blocked_at
       FROM payments
       WHERE account_id = $1
         AND created_at >= LEAST($2::timestamptz, $3::timestamptz, $4::timestamptz)`,
      [
        accountId,
        dayStart,
        windowStart,
        blockStart,
        SPENDING_STATUSES,
        ACCOUNT_BLOCKED,
        VELOCITY_EXCEEDED,
        VELOCITY_BLOCKED,
      ],
    );
    const [row] = rows;
    return {
      spentToday: Money.fromDecimalString(row.spent_today),
      paymentsInWindow: row.payments_in_window,
      velocityBlockedAt: row.velocity_blocked_at,
    };
  }
}
