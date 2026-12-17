import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../lib/db/transaction-runner';
import { DomainError } from '../../../lib/error/domain.error';
import { hashRequest } from '../domain/idempotency/request-hash';
import type { Payment } from '../model/payment.entity';
import { PaymentRepository } from '../repository/payment.repository';

/** The idempotency_key column is varchar(150). */
const MAX_KEY_LENGTH = 150;

/** A key is scoped to one customer. Only bill payment creates payments, so that is the operation. */
@Injectable()
export class IdempotencyService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly transaction: TransactionRunner,
  ) {}

  hash(request: object): string {
    return hashRequest(request);
  }

  /** The original payment of this key, or null when the key is new. */
  async findReplay(accountId: string, key: string, requestHash: string): Promise<Payment | null> {
    if (!key.trim() || key.length > MAX_KEY_LENGTH) {
      throw new DomainError('IDEMPOTENCY_KEY_INVALID', 'Idempotency-Key is missing or too long');
    }
    const original = await this.payments.findByIdempotencyKey(accountId, key);
    if (original && original.requestHash !== requestHash) {
      throw new DomainError(
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used with a different request',
      );
    }
    return original;
  }

  /** Lock, look up, insert: in this order two identical requests cannot both create a payment. */
  insertOnce(payment: Payment): Promise<{ payment: Payment; created: boolean }> {
    return this.transaction.run(async () => {
      await this.transaction.lockAccount(payment.accountId);
      const original = await this.findReplay(
        payment.accountId,
        payment.idempotencyKey,
        payment.requestHash,
      );
      if (original) return { payment: original, created: false };

      await this.payments.insert(payment);
      return { payment, created: true };
    });
  }
}
