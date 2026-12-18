import { AsyncLocalStorage } from 'node:async_hooks';
import type { TransactionRunner } from '../../../lib/db/transaction-runner';
import { Money } from '../../../lib/utils/money';
import type { Payment } from '../model/payment.entity';
import type { PaymentRepository } from '../repository/payment.repository';
import { IdempotencyService } from './idempotency.service';

/** Lets other requests run between two database calls, as a real database does. */
const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Imitates the account lock: it is held until the surrounding run() ends. */
function fakeTransaction(): TransactionRunner {
  const context = new AsyncLocalStorage<Array<() => void>>();
  const locks = new Map<string, Promise<void>>();
  return {
    run: async (work: () => Promise<unknown>) => {
      const releases: Array<() => void> = [];
      try {
        return await context.run(releases, work);
      } finally {
        releases.forEach((release) => release());
      }
    },
    lockAccount: async (accountId: string) => {
      const previous = locks.get(accountId) ?? Promise.resolve();
      let release = () => {};
      locks.set(accountId, new Promise<void>((resolve) => (release = resolve)));
      context.getStore()!.push(release);
      await previous;
    },
  } as unknown as TransactionRunner;
}

function setup() {
  const stored: Payment[] = [];
  const repository = {
    findByIdempotencyKey: async (accountId: string, key: string) => {
      await tick();
      return stored.find((p) => p.accountId === accountId && p.idempotencyKey === key) ?? null;
    },
    insert: async (payment: Payment) => {
      await tick();
      stored.push(payment);
    },
  } as unknown as PaymentRepository;
  const service = new IdempotencyService(repository, fakeTransaction());
  return { service, stored };
}

const request = {
  billerCode: 'ELECTROCO',
  serviceCode: 'BILL',
  billIdentifier: '123456',
  amount: Money.fromDecimalString('350.00'),
};

describe('IdempotencyService', () => {
  const { service } = setup();
  const attempt = (id: string, over: Partial<Payment> = {}) =>
    ({
      id,
      accountId: 'acc-1',
      idempotencyKey: 'key-1',
      requestHash: service.hash(request),
      ...over,
    }) as Payment;

  it('finds nothing for a new key', async () => {
    const { service } = setup();

    await expect(service.findReplay('acc-1', 'key-1', 'hash')).resolves.toBeNull();
  });

  it('returns the original payment for the same key and request', async () => {
    const { service } = setup();
    await service.insertOnce(attempt('first'));

    const replay = await service.findReplay('acc-1', 'key-1', service.hash(request));

    expect(replay?.id).toBe('first');
  });

  it('rejects the same key with a different request', async () => {
    const { service } = setup();
    await service.insertOnce(attempt('first'));
    const changed = service.hash({ ...request, amount: Money.fromDecimalString('351.00') });

    await expect(service.findReplay('acc-1', 'key-1', changed)).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  });

  it('scopes keys to the customer', async () => {
    const { service } = setup();
    await service.insertOnce(attempt('first'));

    await expect(service.findReplay('acc-2', 'key-1', service.hash(request))).resolves.toBeNull();
  });

  it.each(['', '   ', 'k'.repeat(151)])('rejects the invalid key "%s"', async (key) => {
    const { service } = setup();

    await expect(service.findReplay('acc-1', key, 'hash')).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_INVALID',
    });
  });

  it('accepts a key of exactly 150 characters, the size of the column', async () => {
    const { service } = setup();

    await expect(service.findReplay('acc-1', 'k'.repeat(150), 'hash')).resolves.toBeNull();
  });

  it('hashes the same request the same way whatever the field order or amount spelling', () => {
    const reordered = {
      amount: Money.fromDecimalString('350'),
      billIdentifier: '123456',
      serviceCode: 'BILL',
      billerCode: 'ELECTROCO',
    };

    expect(service.hash(reordered)).toBe(service.hash(request));
  });

  describe('hard case 1: the same payment is sent twice at the same moment', () => {
    it('creates one payment and gives both requests the first one', async () => {
      const { service, stored } = setup();

      const results = await Promise.all([
        service.insertOnce(attempt('first')),
        service.insertOnce(attempt('second')),
      ]);

      expect(stored).toHaveLength(1);
      expect(results.map((r) => r.created)).toEqual([true, false]);
      expect(results.map((r) => r.payment.id)).toEqual(['first', 'first']);
    });

    it('rejects the second one when its body is different', async () => {
      const { service, stored } = setup();

      const results = await Promise.allSettled([
        service.insertOnce(attempt('first')),
        service.insertOnce(attempt('second', { requestHash: 'other' })),
      ]);

      expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
      expect(stored).toHaveLength(1);
    });
  });
});
