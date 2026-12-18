import { Money } from '../../../lib/utils/money';
import { PaymentStatus } from '../enum/payment-status.enum';
import type { PaymentStatusLog } from '../model/payment-status-log.entity';
import type { Payment } from '../model/payment.entity';

export type NewStatusLog = Omit<PaymentStatusLog, 'id' | 'seq'>;

export type StatusUpdate = Pick<Payment, 'id' | 'status' | 'failureReason' | 'updatedAt'>;

export interface ActivityQuery {
  accountId: string;
  dayStart: Date;
  windowStart: Date;
  blockStart: Date;
}

export interface Activity {
  spentToday: Money;
  paymentsInWindow: number;
  velocityBlockedAt: Date | null;
}

export class DuplicatePaymentError extends Error {}
export class ConcurrentStatusChangeError extends Error {}

/** Statuses that count towards the daily limit. */
export const SPENDING_STATUSES: PaymentStatus[] = [
  PaymentStatus.FUNDS_HELD,
  PaymentStatus.SENT_TO_BILLER,
  PaymentStatus.UNKNOWN,
  PaymentStatus.COMPLETED,
];

/** All database access of the module. An abstract class so that it can be used as a DI token. */
export abstract class PaymentRepository {
  /** Saves the payment and its first log line. Throws DuplicatePaymentError on a repeated key. */
  abstract insert(payment: Payment): Promise<void>;
  abstract findByIdempotencyKey(accountId: string, key: string): Promise<Payment | null>;
  abstract findByReference(reference: string): Promise<Payment | null>;
  /** Locks the row until the surrounding transaction ends. */
  abstract findByReferenceForUpdate(reference: string): Promise<Payment | null>;
  abstract saveStatus(payment: StatusUpdate, log: NewStatusLog): Promise<void>;
  abstract history(paymentId: string): Promise<PaymentStatusLog[]>;
  abstract listByAccount(accountId: string, limit: number, offset: number): Promise<Payment[]>;
  abstract listByBiller(billerCode: string, from: Date, to: Date): Promise<Payment[]>;
  abstract activity(query: ActivityQuery): Promise<Activity>;
}
