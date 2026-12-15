import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { TransactionRunner } from '../../../lib/db/transaction-runner';
import { DomainError } from '../../../lib/error/domain.error';
import { Money } from '../../../lib/utils/money';
import type { Payment } from '../model/payment.entity';
import { PaymentRepository } from '../repository/payment.repository';

const MAX_KEY_LENGTH = 255;

/** JSON with sorted keys and normalised money, so only a real change alters the hash. */
function canonical(value: unknown): string {
  if (value instanceof Money) return JSON.stringify(value.toDecimalString());
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const entries = Object.entries(value)
    .filter(([, field]) => field !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, field]) => `${JSON.stringify(name)}:${canonical(field)}`);
  return `{${entries.join(',')}}`;
}

/** A key is scoped to one customer. Only bill payment creates payments, so that is the operation. */
@Injectable()
export class IdempotencyService {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly transaction: TransactionRunner,
  ) {}

  hash(request: object): string {
    return createHash('sha256').update(canonical(request)).digest('hex');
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
