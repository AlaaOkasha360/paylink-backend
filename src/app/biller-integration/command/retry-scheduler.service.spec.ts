import { FakeClock } from '../../../pkg/clock/clock.port';
import type { PaymentResultPort } from '../../payment-processing/interface/payment-result.port';
import type {
  BillerAdapter,
  BillerAdapterFactoryPort,
} from '../interface/biller-adapter.port';
import { RetrySchedulerService } from './retry-scheduler.service';

describe('RetrySchedulerService (Command Pattern + FakeClock)', () => {
  let clock: FakeClock;
  let queryStatus: jest.Mock;
  let applyBillerResult: jest.Mock;
  let scheduler: RetrySchedulerService;

  beforeEach(() => {
    clock = new FakeClock(new Date('2026-12-12T10:00:00.000Z'));
    queryStatus = jest.fn();
    applyBillerResult = jest.fn().mockResolvedValue('APPLIED');

    const adapter: BillerAdapter = {
      billerCode: 'electroco',
      inquire: jest.fn(),
      pay: jest.fn(),
      queryStatus,
    };
    const factory: BillerAdapterFactoryPort = {
      getAdapter: jest.fn().mockReturnValue(adapter),
    };
    const paymentResultPort: PaymentResultPort = {
      applyBillerResult,
    };

    scheduler = new RetrySchedulerService(factory, paymentResultPort, clock);
  });

  it('re-queries at 1, 5, and 15 minutes then stops and waits for reconciliation (never auto-refunds)', async () => {
    queryStatus.mockResolvedValue({ status: 'UNKNOWN' });

    const initial = scheduler.scheduleForUnknownPayment('PAY-UNK-1', 'electroco');
    expect(initial.state).toBe('SCHEDULED');
    expect(initial.nextScheduledAt).toEqual(new Date('2026-12-12T10:01:00.000Z'));

    // Before 1 minute: nothing executes
    clock.advanceBySeconds(59);
    expect(await scheduler.processDueRetries()).toHaveLength(0);
    expect(queryStatus).not.toHaveBeenCalled();

    // At T + 1 min: Attempt 1 runs, still UNKNOWN -> next at T + 5 min
    clock.advanceBySeconds(1);
    const run1 = await scheduler.processDueRetries();
    expect(run1).toHaveLength(1);
    expect(run1[0].attemptNumber).toBe(1);
    expect(run1[0].resolved).toBe(false);
    expect(scheduler.getJobStatus('PAY-UNK-1')?.nextScheduledAt).toEqual(
      new Date('2026-12-12T10:05:00.000Z'),
    );

    // At T + 4 min: still not due
    clock.advanceByMinutes(3);
    expect(await scheduler.processDueRetries()).toHaveLength(0);

    // At T + 5 min: Attempt 2 runs, still UNKNOWN -> next at T + 15 min
    clock.advanceByMinutes(1);
    const run2 = await scheduler.processDueRetries();
    expect(run2).toHaveLength(1);
    expect(run2[0].attemptNumber).toBe(2);
    expect(scheduler.getJobStatus('PAY-UNK-1')?.nextScheduledAt).toEqual(
      new Date('2026-12-12T10:15:00.000Z'),
    );

    // At T + 15 min: Attempt 3 runs, still UNKNOWN -> AWAITING_RECONCILIATION
    clock.advanceByMinutes(10);
    const run3 = await scheduler.processDueRetries();
    expect(run3).toHaveLength(1);
    expect(run3[0].attemptNumber).toBe(3);

    const finalJob = scheduler.getJobStatus('PAY-UNK-1');
    expect(finalJob?.state).toBe('AWAITING_RECONCILIATION');
    expect(finalJob?.attemptsCompleted).toBe(3);
    expect(finalJob?.nextScheduledAt).toBeNull();
    expect(scheduler.getPendingCommands()).toHaveLength(0);

    // Even after 60 more minutes, no further retries and NO automatic refund!
    clock.advanceByMinutes(60);
    expect(await scheduler.processDueRetries()).toHaveLength(0);
    expect(queryStatus).toHaveBeenCalledTimes(3);
    expect(applyBillerResult).not.toHaveBeenCalled();
  });

  it('resolves payment via PaymentResultPort when retry #2 gets COMPLETED and stops retrying', async () => {
    queryStatus
      .mockResolvedValueOnce({ status: 'PENDING' })
      .mockResolvedValueOnce({
        status: 'COMPLETED',
        billerReference: 'ELECTRO-TX-99',
      });

    scheduler.scheduleForUnknownPayment('PAY-UNK-2', 'electroco');

    // Attempt 1 at T + 1m -> PENDING
    clock.advanceByMinutes(1);
    await scheduler.processDueRetries();
    expect(applyBillerResult).not.toHaveBeenCalled();

    // Attempt 2 at T + 5m -> COMPLETED
    clock.advanceByMinutes(4);
    const run2 = await scheduler.processDueRetries();
    expect(run2[0].resolved).toBe(true);
    expect(run2[0].queryStatus).toBe('COMPLETED');
    expect(applyBillerResult).toHaveBeenCalledWith({
      reference: 'PAY-UNK-2',
      outcome: 'COMPLETED',
      source: 'RETRY',
      billerReference: 'ELECTRO-TX-99',
      reason: undefined,
    });
    expect(scheduler.getJobStatus('PAY-UNK-2')?.state).toBe('RESOLVED');

    // Attempt 3 at T + 15m must NOT execute
    clock.advanceByMinutes(10);
    expect(await scheduler.processDueRetries()).toHaveLength(0);
    expect(queryStatus).toHaveBeenCalledTimes(2);
  });

  it('resolves payment as FAILED when biller definitively refuses on retry #1', async () => {
    queryStatus.mockResolvedValueOnce({
      status: 'FAILED',
      failureReason: 'Electricity meter is disconnected',
    });

    scheduler.scheduleForUnknownPayment('PAY-UNK-3', 'electroco');
    // Calling schedule twice is idempotent
    scheduler.scheduleForUnknownPayment('PAY-UNK-3', 'electroco');
    expect(scheduler.getPendingCommands()).toHaveLength(1);

    clock.advanceByMinutes(1);
    await scheduler.processDueRetries();

    expect(applyBillerResult).toHaveBeenCalledWith({
      reference: 'PAY-UNK-3',
      outcome: 'FAILED',
      source: 'RETRY',
      billerReference: undefined,
      reason: 'Electricity meter is disconnected',
    });
    expect(scheduler.getJobStatus('PAY-UNK-3')?.state).toBe('RESOLVED');
  });
});
