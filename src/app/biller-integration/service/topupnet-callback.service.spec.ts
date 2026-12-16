import { FakeClock } from '../../../pkg/clock/clock.port';
import type { PaymentResultPort } from '../../payment-processing/interface/payment-result.port';
import { BillerErrorCode } from '../enum/biller-error-code.enum';
import { BillerCallbackLogRepository } from '../repository/biller-callback-log.repository';
import { TopUpNetCallbackService } from './topupnet-callback.service';

describe('TopUpNetCallbackService', () => {
  let repo: BillerCallbackLogRepository;
  let clock: FakeClock;
  let applyBillerResult: jest.Mock;
  let service: TopUpNetCallbackService;

  beforeEach(() => {
    repo = new BillerCallbackLogRepository();
    clock = new FakeClock(new Date('2026-12-12T12:00:00.000Z'));
    applyBillerResult = jest.fn();
    const paymentResultPort: PaymentResultPort = {
      applyBillerResult,
    };
    service = new TopUpNetCallbackService(repo, paymentResultPort, clock);
  });

  it('translates "success" to COMPLETED, delegates to PaymentResultPort, and logs the call', async () => {
    applyBillerResult.mockResolvedValueOnce('APPLIED');

    const response = await service.handleCallback({
      eventId: 'EVT-1',
      reference: 'PAY-100',
      billerReference: 'TOPUP-TX-1',
      status: 'success',
    });

    expect(applyBillerResult).toHaveBeenCalledWith({
      reference: 'PAY-100',
      outcome: 'COMPLETED',
      source: 'CALLBACK',
      billerReference: 'TOPUP-TX-1',
      reason: undefined,
    });
    expect(response).toEqual({
      acknowledged: true,
      reference: 'PAY-100',
      result: 'APPLIED',
      duplicate: false,
    });
    expect(repo.findByPaymentReference('PAY-100')).toHaveLength(1);
    expect(repo.findByPaymentReference('PAY-100')[0].isDuplicate).toBe(false);
  });

  it('logs and flags duplicate callbacks as ignored (Hard Case 6)', async () => {
    applyBillerResult
      .mockResolvedValueOnce('APPLIED')
      .mockResolvedValueOnce('IGNORED_DUPLICATE');

    const first = await service.handleCallback({
      eventId: 'EVT-DUP',
      reference: 'PAY-200',
      billerReference: 'TOPUP-TX-2',
      status: 'success',
    });
    const second = await service.handleCallback({
      eventId: 'EVT-DUP',
      reference: 'PAY-200',
      billerReference: 'TOPUP-TX-2',
      status: 'success',
    });

    expect(first.duplicate).toBe(false);
    expect(second).toEqual({
      acknowledged: true,
      reference: 'PAY-200',
      result: 'IGNORED_DUPLICATE',
      duplicate: true,
    });

    const logs = repo.findByPaymentReference('PAY-200');
    expect(logs).toHaveLength(2);
    expect(logs[0].applyResult).toBe('APPLIED');
    expect(logs[1].applyResult).toBe('IGNORED_DUPLICATE');
    expect(logs[1].isDuplicate).toBe(true);
  });

  it('translates "failed" to FAILED with reason', async () => {
    applyBillerResult.mockResolvedValueOnce('APPLIED');

    await service.handleCallback({
      reference: 'PAY-300',
      status: 'failed',
      reason: 'Subscriber barred',
    });

    expect(applyBillerResult).toHaveBeenCalledWith({
      reference: 'PAY-300',
      outcome: 'FAILED',
      source: 'CALLBACK',
      billerReference: undefined,
      reason: 'Subscriber barred',
    });
  });

  it('throws DomainError if PaymentResultPort is not wired', async () => {
    const unwired = new TopUpNetCallbackService(repo, undefined, clock);

    await expect(
      unwired.handleCallback({ reference: 'PAY-400', status: 'success' }),
    ).rejects.toMatchObject({ code: BillerErrorCode.BILLER_UNAVAILABLE });
  });
});
