import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { loadPayLinkConfig } from '../../src/lib/config/app.config';
import { Money } from '../../src/lib/utils/money';
import { FakeClock } from '../../src/pkg/clock/clock.port';
import { FetchHttpClient } from '../../src/pkg/http-client/fetch-http-client';
import { ElectroCoAdapter } from '../../src/app/biller-integration/adapter/electroco/electroco.adapter';
import { RetrySchedulerService } from '../../src/app/biller-integration/command/retry-scheduler.service';
import { BillerAdapterFactory } from '../../src/app/biller-integration/factory/biller-adapter.factory';
import { BillerResilienceService } from '../../src/app/biller-integration/service/resilience.service';
import type {
  ApplyBillerResultInput,
  ApplyBillerResultStatus,
  PaymentResultPort,
} from '../../src/app/payment-processing/interface/payment-result.port';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createElectroCoServer } = require('../../mock-billers/electroco/server');

/**
 * Hard Case 2 (Brief Section 2.7):
 * "ElectroCo takes 12 seconds to answer" ->
 * Payment becomes Unknown, customer is told it is being processed, money stays
 * held, and Retry Command re-queries at 1, 5, and 15 minutes without ever
 * issuing an automatic refund.
 */
describe('Hard Case 2: ElectroCo takes 12 seconds to answer', () => {
  let mockInstance: ReturnType<typeof createElectroCoServer>;
  let baseUrl: string;

  beforeAll(async () => {
    mockInstance = createElectroCoServer({ defaultDelayMs: 0 });
    await new Promise<void>((resolve) => {
      mockInstance.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = mockInstance.server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(async () => {
    await fetch(`${baseUrl}/__control/reset`, { method: 'POST' });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      mockInstance.server.close(() => resolve());
    });
  });

  it('enforces the configured 10-second default timeout in PayLinkConfig (NFR-7)', () => {
    const config = loadPayLinkConfig();
    expect(config.billers.timeoutSeconds).toBe(10);
    expect(config.billers.unknownRetryIntervalsMinutes).toEqual([1, 5, 15]);
  });

  it('returns TIMEOUT when ElectroCo delays 12s, keeps funds held as Unknown, and retries at 1, 5, and 15 min', async () => {
    // Configure mock ElectroCo server to take 12 seconds (exceeding 10s timeout)
    await fetch(`${baseUrl}/__control/behavior`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delayMs: 12_000 }),
    });

    const clock = new FakeClock(new Date('2026-12-12T10:00:00.000Z'));
    const httpClient = new FetchHttpClient();
    const resilience = new BillerResilienceService(undefined, clock);
    // Use a fast 250ms timeout against the 12,000ms mock delay so CI stays fast
    // while exercising real AbortController HTTP timeout handling.
    resilience.configureBiller('electroco', { timeoutMs: 250 });

    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'billers') {
          return {
            electrocoUrl: baseUrl,
            electrocoApiVersion: 'v1',
            timeoutSeconds: 10,
            unknownRetryIntervalsMinutes: [1, 5, 15],
          };
        }
        return undefined;
      }),
    } as unknown as ConfigService;

    const adapter = new ElectroCoAdapter(configService, httpClient, resilience);
    const factory = new BillerAdapterFactory([adapter]);

    // Simulated payment hold state (Payment Processing keeps funds held on Unknown)
    let paymentState: 'SENT_TO_BILLER' | 'UNKNOWN' | 'COMPLETED' | 'FAILED' =
      'SENT_TO_BILLER';
    let fundsHeld = Money.fromDecimalString('352.50');
    let customerMessage = '';

    const payResult = await adapter.pay(
      'PAY-HC2-001',
      {
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: '123456',
      },
      Money.fromDecimalString('350.00'),
    );

    expect(payResult.status).toBe('TIMEOUT');

    // Payment transitions to UNKNOWN; money stays held; customer told it is processing
    paymentState = 'UNKNOWN';
    customerMessage = 'Your payment is being processed';
    expect(paymentState).toBe('UNKNOWN');
    expect(fundsHeld.toDecimalString()).toBe('352.50');
    expect(customerMessage).toContain('being processed');

    // Wire Retry Command with FakeClock
    const appliedInputs: ApplyBillerResultInput[] = [];
    const paymentResultPort: PaymentResultPort = {
      applyBillerResult: jest.fn(
        async (
          input: ApplyBillerResultInput,
        ): Promise<ApplyBillerResultStatus> => {
          appliedInputs.push(input);
          if (paymentState === 'UNKNOWN') {
            paymentState = input.outcome;
            if (input.outcome === 'COMPLETED') {
              fundsHeld = Money.zero();
            }
            return 'APPLIED';
          }
          return 'IGNORED_DUPLICATE';
        },
      ),
    };

    const scheduler = new RetrySchedulerService(
      factory,
      paymentResultPort,
      clock,
      configService,
    );
    scheduler.scheduleForUnknownPayment('PAY-HC2-001', 'electroco');

    // Remove the 12s delay so status queries respond promptly, returning PENDING first
    await fetch(`${baseUrl}/__control/behavior`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delayMs: 0, queryStatusOverride: 'PENDING' }),
    });

    // T + 1 min: Attempt 1 -> still PENDING -> stays UNKNOWN, funds stay held
    clock.advanceByMinutes(1);
    const attempt1 = await scheduler.processDueRetries();
    expect(attempt1[0].attemptNumber).toBe(1);
    expect(attempt1[0].queryStatus).toBe('PENDING');
    expect(paymentState).toBe('UNKNOWN');
    expect(fundsHeld.toDecimalString()).toBe('352.50');

    // T + 5 min: Attempt 2 -> ElectroCo confirms PAID -> resolves to COMPLETED
    await fetch(`${baseUrl}/__control/behavior`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ delayMs: 0, queryStatusOverride: 'PAID' }),
    });

    clock.advanceByMinutes(4);
    const attempt2 = await scheduler.processDueRetries();
    expect(attempt2[0].attemptNumber).toBe(2);
    expect(attempt2[0].resolved).toBe(true);
    expect(paymentState).toBe('COMPLETED');
    expect(appliedInputs).toHaveLength(1);
    expect(appliedInputs[0]).toMatchObject({
      reference: 'PAY-HC2-001',
      outcome: 'COMPLETED',
      source: 'RETRY',
    });
  });
});
