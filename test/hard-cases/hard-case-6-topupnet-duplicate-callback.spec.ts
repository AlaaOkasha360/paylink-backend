import type { AddressInfo } from 'node:net';
import { Global, INestApplication, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { loadPayLinkConfig } from '../../src/lib/config/app.config';
import { DI_TOKENS } from '../../src/lib/di/tokens';
import { Money } from '../../src/lib/utils/money';
import { BillerIntegrationModule } from '../../src/app/biller-integration/biller-integration.module';
import type { BillerAdapterFactoryPort } from '../../src/app/biller-integration/interface/biller-adapter.port';
import { BillerCallbackLogRepository } from '../../src/app/biller-integration/repository/biller-callback-log.repository';
import type {
  ApplyBillerResultInput,
  ApplyBillerResultStatus,
  PaymentResultPort,
} from '../../src/app/payment-processing/interface/payment-result.port';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createTopUpNetServer } = require('../../mock-billers/topupnet/server');

/**
 * Hard Case 6 (Brief Section 2.7):
 * "TopUpNet calls the callback twice with 'success'" ->
 * Payment completes once; the second callback is ignored and logged.
 */
describe('Hard Case 6: TopUpNet sends duplicate "success" callbacks', () => {
  let app: INestApplication;
  let appUrl: string;
  let topUpMock: ReturnType<typeof createTopUpNetServer>;
  let topUpUrl: string;
  let callbackLogRepo: BillerCallbackLogRepository;
  let adapterFactory: BillerAdapterFactoryPort;

  const paymentStates = new Map<string, string>();
  let completionCount = 0;

  beforeAll(async () => {
    topUpMock = createTopUpNetServer({ defaultCallbackDelayMs: 30 });
    await new Promise<void>((resolve) =>
      topUpMock.server.listen(0, '127.0.0.1', () => resolve()),
    );
    topUpUrl = `http://127.0.0.1:${(topUpMock.server.address() as AddressInfo).port}`;
    process.env.TOPUPNET_URL = topUpUrl;

    const paymentResultPort: PaymentResultPort = {
      applyBillerResult: async (
        input: ApplyBillerResultInput,
      ): Promise<ApplyBillerResultStatus> => {
        const current = paymentStates.get(input.reference);
        if (current === 'COMPLETED' || current === 'FAILED') {
          return 'IGNORED_DUPLICATE';
        }
        paymentStates.set(input.reference, input.outcome);
        if (input.outcome === 'COMPLETED') {
          completionCount += 1;
        }
        return 'APPLIED';
      },
    };

    @Global()
    @Module({
      providers: [
        {
          provide: DI_TOKENS.PAYMENT_RESULT_PORT,
          useValue: paymentResultPort,
        },
      ],
      exports: [DI_TOKENS.PAYMENT_RESULT_PORT],
    })
    class StubPaymentResultModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [loadPayLinkConfig],
        }),
        StubPaymentResultModule,
        BillerIntegrationModule,
      ],
    }).compile();

    // Ensure optional provider is bound cleanly on TopUpNetCallbackService
    app = moduleRef.createNestApplication();
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as AddressInfo;
    appUrl = `http://127.0.0.1:${addr.port}`;

    callbackLogRepo = moduleRef.get(BillerCallbackLogRepository);
    adapterFactory = moduleRef.get(DI_TOKENS.BILLER_ADAPTER_FACTORY);
  });

  beforeEach(async () => {
    paymentStates.clear();
    completionCount = 0;
    callbackLogRepo.clear();
    await fetch(`${topUpUrl}/__control/reset`, { method: 'POST' });
  });

  afterAll(async () => {
    delete process.env.TOPUPNET_URL;
    await app.close();
    await new Promise<void>((resolve) => topUpMock.server.close(() => resolve()));
  });

  it('completes the payment exactly once when TopUpNet delivers two identical success callbacks and logs both', async () => {
    const reference = 'PAY-HC6-TOPUP-001';
    paymentStates.set(reference, 'SENT_TO_BILLER');

    // Configure TopUpNet mock to deliver 2 duplicate callbacks
    await fetch(`${topUpUrl}/__control/behavior`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callbackDelayMs: 30,
        callbackOutcome: 'success',
        duplicateCallbacks: 2,
      }),
    });

    const adapter = adapterFactory.getAdapter('topupnet');
    const accepted = await adapter.pay(
      reference,
      {
        billerCode: 'topupnet',
        serviceCode: 'mobile',
        billIdentifier: '01012345678',
        fields: { callbackUrl: `${appUrl}/callbacks/topupnet` },
      },
      Money.fromDecimalString('100.00'),
    );

    expect(accepted.status).toBe('ACCEPTED');

    // Wait up to 2s for both async callbacks from TopUpNet mock to arrive
    const deadline = Date.now() + 2000;
    while (
      callbackLogRepo.findByPaymentReference(reference).length < 2 &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }

    const logs = callbackLogRepo.findByPaymentReference(reference);
    expect(logs).toHaveLength(2);
    expect(logs[0].applyResult).toBe('APPLIED');
    expect(logs[0].isDuplicate).toBe(false);
    expect(logs[1].applyResult).toBe('IGNORED_DUPLICATE');
    expect(logs[1].isDuplicate).toBe(true);

    // Crucial Hard Case 6 invariant: completed ONCE, never twice!
    expect(completionCount).toBe(1);
    expect(paymentStates.get(reference)).toBe('COMPLETED');
  });
});
