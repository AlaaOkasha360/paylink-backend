import { FakeClock } from '../../src/pkg/clock/clock.port';
import { Money } from '../../src/lib/utils/money';
import { PaymentStatus } from '../../src/app/payment-processing/enum/payment-status.enum';
import type { Payment } from '../../src/app/payment-processing/model/payment.entity';
import type { PaymentRepository } from '../../src/app/payment-processing/repository/payment.repository';
import { PaymentResultService } from '../../src/app/payment-processing/service/payment-result.service';
import { PaymentTransitions } from '../../src/app/payment-processing/service/payment-transitions.service';

/**
 * The same biller result arrives many times at once (a duplicate callback, a retry and the
 * nightly settlement together). PaymentResultPort must apply it once: one finalizeCharge, one
 * release, one event. The payment row lock is simulated by a queue of transactions.
 */
function setup(status: PaymentStatus) {
  const payment = {
    id: 'p1', paymentReference: 'PL-1', accountId: 'acc-1', walletId: 'w-1', agentId: null, billerCode: 'topupnet',
    billAmount: Money.fromDecimalString('100.00'), serviceFee: Money.fromDecimalString('1.50'),
    totalAmount: Money.fromDecimalString('101.50'), status, failureReason: null,
  } as Payment;
  const repository = {
    findByReferenceForUpdate: async () => payment,
    saveStatus: async (update: Partial<Payment>) => {
      Object.assign(payment, update);
    },
  } as unknown as PaymentRepository;

  let queue: Promise<unknown> = Promise.resolve();
  const transaction = {
    run: <T>(work: () => Promise<T>) => {
      const result = queue.then(work);
      queue = result.catch(() => undefined);
      return result;
    },
  } as never;

  const wallet = { finalizeCharge: jest.fn(async () => undefined), releaseHold: jest.fn(async () => undefined) };
  const events = { publish: jest.fn(async () => undefined) };
  const clock = new FakeClock();
  const service = new PaymentResultService(
    repository, transaction, new PaymentTransitions(repository, clock), wallet as never, events as never, clock,
  );
  return { service, payment, wallet, events };
}

const input = (outcome: 'COMPLETED' | 'FAILED', source: 'CALLBACK' | 'RETRY' | 'SETTLEMENT') =>
  ({ reference: 'PL-1', outcome, source }) as const;

describe('Duplicate biller results', () => {
  it('ten identical callbacks charge the wallet once', async () => {
    const t = setup(PaymentStatus.SENT_TO_BILLER);
    const statuses = await Promise.all(Array.from({ length: 10 }, () => t.service.applyBillerResult(input('COMPLETED', 'CALLBACK'))));

    expect(statuses.filter((s) => s === 'APPLIED')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'IGNORED_DUPLICATE')).toHaveLength(9);
    expect(t.wallet.finalizeCharge).toHaveBeenCalledTimes(1);
    expect(t.events.publish).toHaveBeenCalledTimes(1);
    expect(t.payment.status).toBe(PaymentStatus.COMPLETED);
  });

  it('a callback, a retry and a settlement for the same result apply it once', async () => {
    const t = setup(PaymentStatus.UNKNOWN);
    await Promise.all([
      t.service.applyBillerResult(input('COMPLETED', 'CALLBACK')),
      t.service.applyBillerResult(input('COMPLETED', 'RETRY')),
      t.service.applyBillerResult(input('COMPLETED', 'SETTLEMENT')),
    ]);

    expect(t.wallet.finalizeCharge).toHaveBeenCalledTimes(1);
  });

  it('duplicate refusals release the hold once', async () => {
    const t = setup(PaymentStatus.SENT_TO_BILLER);
    await Promise.all(Array.from({ length: 5 }, () => t.service.applyBillerResult(input('FAILED', 'CALLBACK'))));

    expect(t.wallet.releaseHold).toHaveBeenCalledTimes(1);
    expect(t.payment.status).toBe(PaymentStatus.REFUNDED);
  });

  it('a late refusal never undoes a completed payment', async () => {
    const t = setup(PaymentStatus.SENT_TO_BILLER);
    const [completed, refused] = await Promise.all([
      t.service.applyBillerResult(input('COMPLETED', 'CALLBACK')),
      t.service.applyBillerResult(input('FAILED', 'SETTLEMENT')),
    ]);

    expect(completed).toBe('APPLIED');
    expect(refused).toBe('REJECTED_TRANSITION');
    expect(t.wallet.releaseHold).not.toHaveBeenCalled();
    expect(t.payment.status).toBe(PaymentStatus.COMPLETED);
  });
});
