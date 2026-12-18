import { FakeClock } from '../../../pkg/clock/clock.port';
import { DomainError } from '../../../lib/error/domain.error';
import { Money } from '../../../lib/utils/money';
import { PaymentStatus } from '../enum/payment-status.enum';
import type { Payment } from '../model/payment.entity';
import type { NewStatusLog, PaymentRepository } from '../repository/payment.repository';
import type { ApplyBillerResultInput } from '../interface/payment-result.port';
import { PaymentResultService } from './payment-result.service';
import { PaymentTransitions } from './payment-transitions.service';

const money = (value: string) => Money.fromDecimalString(value);

function setup(status: PaymentStatus) {
  const trace: string[] = [];
  let inTransaction = false;
  const where = () => (inTransaction ? 'in transaction' : 'outside transaction');

  const payment = {
    id: 'p1',
    paymentReference: 'PL-1',
    accountId: 'acc-1',
    walletId: 'w-1',
    agentId: 'agent-1',
    billerCode: 'ELECTROCO',
    billAmount: money('350.00'),
    serviceFee: money('2.50'),
    totalAmount: money('352.50'),
    status,
    failureReason: null,
  } as Payment;

  const logs: NewStatusLog[] = [];
  const repository = {
    findByReferenceForUpdate: async (reference: string) => {
      trace.push(`lock row ${where()}`);
      return reference === payment.paymentReference ? payment : null;
    },
    saveStatus: async (_update: unknown, log: NewStatusLog) => {
      logs.push(log);
    },
  } as unknown as PaymentRepository;

  const transaction = {
    run: async (work: () => Promise<unknown>) => {
      inTransaction = true;
      try {
        return await work();
      } finally {
        inTransaction = false;
      }
    },
  } as never;

  const wallet = {
    finalizeCharge: jest.fn(async () => {
      trace.push(`finalizeCharge ${where()}`);
    }),
    releaseHold: jest.fn(async () => {
      trace.push(`releaseHold ${where()}`);
    }),
  };
  const events = {
    publish: jest.fn(async () => {
      trace.push(`publish ${where()}`);
    }),
  };

  const clock = new FakeClock();
  const service = new PaymentResultService(
    repository,
    transaction,
    new PaymentTransitions(repository, clock),
    wallet as never,
    events as never,
    clock,
  );
  return { service, payment, logs, wallet, events, trace };
}

const result = (over: Partial<ApplyBillerResultInput> = {}): ApplyBillerResultInput => ({
  reference: 'PL-1',
  outcome: 'COMPLETED',
  source: 'CALLBACK',
  ...over,
});

describe('PaymentResultService', () => {
  describe('a success result', () => {
    it.each([PaymentStatus.UNKNOWN, PaymentStatus.SENT_TO_BILLER])(
      'completes a payment that is %s and charges the wallet once',
      async (status) => {
        const { service, payment, wallet, events } = setup(status);

        await expect(service.applyBillerResult(result())).resolves.toBe('APPLIED');

        expect(payment.status).toBe(PaymentStatus.COMPLETED);
        expect(wallet.finalizeCharge).toHaveBeenCalledTimes(1);
        expect(wallet.finalizeCharge).toHaveBeenCalledWith(
          'w-1',
          money('350.00'),
          money('2.50'),
          'agent-1',
          'PL-1',
        );
        expect(events.publish).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'PaymentCompleted',
            paymentReference: 'PL-1',
            billAmount: '350.00',
            serviceFee: '2.50',
            totalAmount: '352.50',
          }),
        );
      },
    );

    it('records where the result came from in the status log', async () => {
      const { service, logs } = setup(PaymentStatus.UNKNOWN);

      await service.applyBillerResult(result({ source: 'SETTLEMENT' }));

      expect(logs).toEqual([
        expect.objectContaining({
          fromStatus: PaymentStatus.UNKNOWN,
          toStatus: PaymentStatus.COMPLETED,
          triggerEvent: 'BILLER_SETTLEMENT',
        }),
      ]);
    });
  });

  describe('a failure result', () => {
    it('fails the payment, releases the whole hold and refunds it', async () => {
      const { service, payment, wallet, logs, events } = setup(PaymentStatus.UNKNOWN);

      await expect(
        service.applyBillerResult(result({ outcome: 'FAILED', reason: 'INVALID_METER' })),
      ).resolves.toBe('APPLIED');

      expect(payment.status).toBe(PaymentStatus.REFUNDED);
      expect(payment.failureReason).toBe('INVALID_METER');
      expect(wallet.releaseHold).toHaveBeenCalledTimes(1);
      expect(wallet.releaseHold).toHaveBeenCalledWith(
        'w-1',
        money('352.50'),
        'PL-1',
        'SYSTEM',
        'INVALID_METER',
      );
      expect(wallet.finalizeCharge).not.toHaveBeenCalled();
      expect(logs.map((log) => `${log.fromStatus}->${log.toStatus}`)).toEqual([
        'UNKNOWN->FAILED',
        'FAILED->REFUNDED',
      ]);
      expect(events.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'PaymentFailed',
          totalAmount: '352.50',
          reason: 'INVALID_METER',
        }),
      );
    });

    it('uses a default reason when the biller gives none', async () => {
      const { service, payment } = setup(PaymentStatus.SENT_TO_BILLER);

      await service.applyBillerResult(result({ outcome: 'FAILED' }));

      expect(payment.failureReason).toBe('BILLER_REFUSED');
    });
  });

  describe('hard case 6: the same result arrives twice', () => {
    it('completes once and ignores the second success', async () => {
      const { service, wallet, events, logs } = setup(PaymentStatus.UNKNOWN);

      const first = await service.applyBillerResult(result());
      const second = await service.applyBillerResult(result());

      expect([first, second]).toEqual(['APPLIED', 'IGNORED_DUPLICATE']);
      expect(wallet.finalizeCharge).toHaveBeenCalledTimes(1);
      expect(events.publish).toHaveBeenCalledTimes(1);
      expect(logs).toHaveLength(1);
    });

    it('releases the hold once when a failure arrives twice', async () => {
      const { service, wallet, events } = setup(PaymentStatus.UNKNOWN);

      const first = await service.applyBillerResult(result({ outcome: 'FAILED' }));
      const second = await service.applyBillerResult(result({ outcome: 'FAILED', source: 'RETRY' }));

      expect([first, second]).toEqual(['APPLIED', 'IGNORED_DUPLICATE']);
      expect(wallet.releaseHold).toHaveBeenCalledTimes(1);
      expect(events.publish).toHaveBeenCalledTimes(1);
    });
  });

  describe('a result that does not fit the life cycle', () => {
    it.each([
      [PaymentStatus.COMPLETED, 'FAILED'],
      [PaymentStatus.REFUNDED, 'COMPLETED'],
      [PaymentStatus.FUNDS_HELD, 'COMPLETED'],
      [PaymentStatus.REJECTED, 'FAILED'],
    ] as const)('is rejected for a %s payment with outcome %s', async (status, outcome) => {
      const { service, payment, wallet, events, logs } = setup(status);

      await expect(service.applyBillerResult(result({ outcome }))).resolves.toBe(
        'REJECTED_TRANSITION',
      );

      expect(payment.status).toBe(status);
      expect(wallet.finalizeCharge).not.toHaveBeenCalled();
      expect(wallet.releaseHold).not.toHaveBeenCalled();
      expect(events.publish).not.toHaveBeenCalled();
      expect(logs).toHaveLength(0);
    });
  });

  describe('safety', () => {
    it('locks the row and moves the money inside the transaction, and publishes after it', async () => {
      const { service, trace } = setup(PaymentStatus.UNKNOWN);

      await service.applyBillerResult(result({ outcome: 'FAILED' }));

      expect(trace).toEqual([
        'lock row in transaction',
        'releaseHold in transaction',
        'publish outside transaction',
      ]);
    });

    it('publishes nothing when the wallet fails, so the whole result can be retried', async () => {
      const { service, wallet, events } = setup(PaymentStatus.UNKNOWN);
      wallet.releaseHold.mockRejectedValueOnce(new Error('wallet down'));

      await expect(service.applyBillerResult(result({ outcome: 'FAILED' }))).rejects.toThrow(
        'wallet down',
      );

      expect(events.publish).not.toHaveBeenCalled();
    });

    it('fails clearly for an unknown reference', async () => {
      const { service } = setup(PaymentStatus.UNKNOWN);

      await expect(service.applyBillerResult(result({ reference: 'nope' }))).rejects.toBeInstanceOf(
        DomainError,
      );
    });
  });
});
