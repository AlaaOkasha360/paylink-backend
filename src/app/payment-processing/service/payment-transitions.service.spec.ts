import { FakeClock } from '../../../pkg/clock/clock.port';
import { IllegalTransitionError } from '../domain/state/payment-state-machine';
import { PaymentEventType, PaymentStatus } from '../enum/payment-status.enum';
import type { Payment } from '../model/payment.entity';
import type { NewStatusLog, PaymentRepository } from '../repository/payment.repository';
import { PaymentTransitions } from './payment-transitions.service';

describe('PaymentTransitions', () => {
  function setup(status: PaymentStatus) {
    const logs: NewStatusLog[] = [];
    const repository = {
      saveStatus: async (_payment: Payment, log: NewStatusLog) => {
        logs.push(log);
      },
    } as unknown as PaymentRepository;
    const service = new PaymentTransitions(repository, new FakeClock());
    const payment = { id: 'p1', status, failureReason: null } as Payment;
    return { service, payment, logs };
  }

  it('changes the status and saves a log line', async () => {
    const { service, payment, logs } = setup(PaymentStatus.INITIATED);

    await service.apply(payment, PaymentEventType.REJECT, 'SYSTEM', 'DAILY_LIMIT_EXCEEDED');

    expect(payment.status).toBe(PaymentStatus.REJECTED);
    expect(payment.failureReason).toBe('DAILY_LIMIT_EXCEEDED');
    expect(logs).toEqual([
      expect.objectContaining({
        paymentId: 'p1',
        fromStatus: PaymentStatus.INITIATED,
        toStatus: PaymentStatus.REJECTED,
        triggerEvent: 'SYSTEM',
      }),
    ]);
  });

  it('saves nothing when the transition is forbidden', async () => {
    const { service, payment, logs } = setup(PaymentStatus.UNKNOWN);

    await expect(service.apply(payment, PaymentEventType.RELEASE, 'SYSTEM')).rejects.toThrow(
      IllegalTransitionError,
    );
    expect(payment.status).toBe(PaymentStatus.UNKNOWN);
    expect(logs).toHaveLength(0);
  });

  it('leaves the payment unchanged when saving fails', async () => {
    const repository = {
      saveStatus: async () => {
        throw new Error('database down');
      },
    } as unknown as PaymentRepository;
    const service = new PaymentTransitions(repository, new FakeClock());
    const payment = { id: 'p1', status: PaymentStatus.INITIATED, failureReason: null } as Payment;

    await expect(service.apply(payment, PaymentEventType.REJECT, 'SYSTEM', 'X')).rejects.toThrow(
      'database down',
    );
    expect(payment.status).toBe(PaymentStatus.INITIATED);
    expect(payment.failureReason).toBeNull();
  });
});
