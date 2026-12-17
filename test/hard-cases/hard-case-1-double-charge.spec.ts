import { Money } from '../../src/lib/utils/money';
import { FakeClock } from '../../src/pkg/clock/clock.port';
import { PaymentStatus } from '../../src/app/payment-processing/enum/payment-status.enum';
import type { Payment } from '../../src/app/payment-processing/model/payment.entity';
import type { NewStatusLog, PaymentRepository } from '../../src/app/payment-processing/repository/payment.repository';
import { IdempotencyService } from '../../src/app/payment-processing/service/idempotency.service';
import { PaymentTransitions } from '../../src/app/payment-processing/service/payment-transitions.service';
import { PaymentService } from '../../src/app/payment-processing/service/payment.service';

/**
 * Hard case 1: the customer taps "Pay" twice, or the network retries the request, with the
 * same Idempotency-Key at the same moment. The wallet must be charged once and the biller
 * called once. The database makes the two requests take turns with an account lock; the fake
 * transaction below does the same with a queue, so this test proves the order of the steps.
 */
const money = (value: string) => Money.fromDecimalString(value);

function setup() {
  const store = new Map<string, Payment>();
  const logs: NewStatusLog[] = [];
  const repository = {
    findByIdempotencyKey: async (accountId: string, key: string) =>
      [...store.values()].find((p) => p.accountId === accountId && p.idempotencyKey === key) ?? null,
    insert: async (payment: Payment) => {
      store.set(payment.paymentReference, payment);
    },
    findByReference: async (reference: string) => store.get(reference) ?? null,
    findByReferenceForUpdate: async (reference: string) => store.get(reference) ?? null,
    saveStatus: async (update: Partial<Payment>, log: NewStatusLog) => {
      Object.assign([...store.values()].find((p) => p.id === update.id)!, update);
      logs.push(log);
    },
    activity: async () => ({ spentToday: Money.zero(), paymentsInWindow: 0, velocityBlockedAt: null }),
  } as unknown as PaymentRepository;

  // One transaction at a time, like the advisory lock of one account.
  let queue: Promise<unknown> = Promise.resolve();
  const transaction = {
    run: <T>(work: () => Promise<T>) => {
      const result = queue.then(work);
      queue = result.catch(() => undefined);
      return result;
    },
    lockAccount: async () => undefined,
  } as never;

  const wallet = { holdFunds: jest.fn(async () => undefined) };
  const adapter = {
    inquire: async () => ({ billIdentifier: 'M-1', billAmount: money('350.00') }),
    pay: jest.fn(async () => ({ status: 'COMPLETED' as const })),
  };
  const results = {
    applyBillerResult: jest.fn(async ({ reference }: { reference: string }) => {
      store.get(reference)!.status = PaymentStatus.COMPLETED;
      return 'APPLIED' as const;
    }),
  };
  const clock = new FakeClock();
  const service = new PaymentService(
    repository,
    new IdempotencyService(repository, transaction),
    new PaymentTransitions(repository, clock),
    transaction,
    {
      findForPayment: async () => ({
        accountId: 'acc-1', walletId: 'w-1', accountType: 'CUSTOMER', verificationLevel: 'BASIC', status: 'ACTIVE',
      }),
    } as never,
    { findService: async () => ({ billerId: 'b', billerCode: 'electroco', serviceId: 's', serviceType: 'ELECTRICITY', enabled: true }) } as never,
    { calculateFee: async () => money('2.50') } as never,
    { activityWindow: () => ({ dayStart: new Date(), windowStart: new Date(), blockStart: new Date() }), evaluate: async () => ({ allowed: true }) } as never,
    wallet as never,
    { getAdapter: () => adapter } as never,
    results as never,
    { publish: jest.fn() } as never,
    clock,
  );
  return { service, store, wallet, adapter };
}

const request = { billerCode: 'electroco', serviceType: 'ELECTRICITY' as const, billIdentifier: 'M-1', amount: '350.00' };

describe('Hard case 1: the same payment request twice at the same moment', () => {
  it('creates one payment, holds the money once and calls the biller once', async () => {
    const t = setup();
    const [first, second] = await Promise.all([
      t.service.pay('acc-1', 'key-1', request),
      t.service.pay('acc-1', 'key-1', request),
    ]);

    expect(t.store.size).toBe(1);
    expect(second.paymentReference).toBe(first.paymentReference);
    expect(t.wallet.holdFunds).toHaveBeenCalledTimes(1);
    expect(t.adapter.pay).toHaveBeenCalledTimes(1);
  });

  it('survives ten simultaneous copies', async () => {
    const t = setup();
    const views = await Promise.all(Array.from({ length: 10 }, () => t.service.pay('acc-1', 'key-1', request)));

    expect(new Set(views.map((v) => v.paymentReference)).size).toBe(1);
    expect(t.wallet.holdFunds).toHaveBeenCalledTimes(1);
    expect(t.adapter.pay).toHaveBeenCalledTimes(1);
  });

  it('two different keys are two different payments', async () => {
    const t = setup();
    await Promise.all([t.service.pay('acc-1', 'key-1', request), t.service.pay('acc-1', 'key-2', request)]);

    expect(t.store.size).toBe(2);
    expect(t.wallet.holdFunds).toHaveBeenCalledTimes(2);
  });

  it('a later retry gets the stored result without another hold or biller call', async () => {
    const t = setup();
    const first = await t.service.pay('acc-1', 'key-1', request);
    const retry = await t.service.pay('acc-1', 'key-1', request);

    expect(retry).toEqual(first);
    expect(t.wallet.holdFunds).toHaveBeenCalledTimes(1);
    expect(t.adapter.pay).toHaveBeenCalledTimes(1);
  });
});
