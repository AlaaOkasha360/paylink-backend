import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { BillerIntegrationModule } from '../../src/app/biller-integration/biller-integration.module';
import { BillerAdapterFactory } from '../../src/app/biller-integration/factory/biller-adapter.factory';
import type { PaymentResultPort } from '../../src/app/payment-processing/interface/payment-result.port';
import { loadPayLinkConfig } from '../../src/lib/config/app.config';
import { DI_TOKENS } from '../../src/lib/di/tokens';
import { Money } from '../../src/lib/utils/money';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createNetCoServer } = require('../../mock-billers/netco/server');

/**
 * Integration test for NetCo (4th biller — Internet bills, daily batch CSV,
 * no live inquiry) against the live NetCo mock HTTP server and NestJS module.
 */
describe('NetCo Batch CSV Integration (Mock Server + Adapter + Swagger)', () => {
  let netCoMock: ReturnType<typeof createNetCoServer>;
  let netCoUrl: string;
  const originalNetCoUrl = process.env.NETCO_URL;

  beforeAll(async () => {
    netCoMock = createNetCoServer({ defaultDelayMs: 0, autoProcess: false });
    await new Promise<void>((resolve) => {
      netCoMock.server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = netCoMock.server.address() as AddressInfo;
    netCoUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    process.env.NETCO_URL = originalNetCoUrl;
    await new Promise<void>((resolve) => netCoMock.server.close(() => resolve()));
  });

  beforeEach(() => {
    netCoMock.resetState();
    process.env.NETCO_URL = netCoUrl;
  });

  it('queues internet payments with no live inquiry, uploads CSV batch, waits for overnight processing, and applies next-morning CSV results', async () => {
    const applyBillerResult = jest.fn().mockResolvedValue('APPLIED');
    const mockPaymentResultPort: PaymentResultPort = { applyBillerResult };

    @Global()
    @Module({
      providers: [
        { provide: DI_TOKENS.PAYMENT_RESULT_PORT, useValue: mockPaymentResultPort },
      ],
      exports: [DI_TOKENS.PAYMENT_RESULT_PORT],
    })
    class StubPaymentResultModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [loadPayLinkConfig] }),
        StubPaymentResultModule,
        BillerIntegrationModule,
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    await app.init();

    // 1. Factory resolves all 4 billers including netco
    const factory = moduleRef.get(BillerAdapterFactory);
    expect(factory.listSupportedBillers()).toEqual([
      'aquaco',
      'electroco',
      'netco',
      'topupnet',
    ]);

    const netco = factory.getAdapter('netco');

    // 2. Inquiry makes ZERO live HTTP calls to NetCo
    const inq = await netco.inquire({
      billerCode: 'netco',
      serviceCode: 'INTERNET',
      billIdentifier: 'NET-SUB-101',
      fields: { amount: '250.00' },
    });
    expect(inq.billAmount.toDecimalString()).toBe('250.00');
    expect(netCoMock.state.requests).toHaveLength(0);

    // 3. Pay queues two payments (one valid, one suspended subscriber) -> ACCEPTED
    const p1 = await netco.pay(
      'PL-NETCO-001',
      { billerCode: 'netco', serviceCode: 'INTERNET', billIdentifier: 'NET-SUB-101' },
      Money.fromDecimalString('250.00'),
    );
    const p2 = await netco.pay(
      'PL-NETCO-002',
      { billerCode: 'netco', serviceCode: 'INTERNET', billIdentifier: 'SUSPENDED-404' },
      Money.fromDecimalString('180.00'),
    );
    expect(p1.status).toBe('ACCEPTED');
    expect(p2.status).toBe('ACCEPTED');

    // 4. Inspect pending queue and trigger daily CSV upload via REST API
    const pendingRes = await request(app.getHttpServer())
      .get('/biller-batches/netco/pending')
      .expect(200);
    expect(pendingRes.body).toHaveLength(2);

    const uploadRes = await request(app.getHttpServer())
      .post('/biller-batches/netco/upload')
      .expect(200);
    const batchId = uploadRes.body.batchId as string;
    expect(batchId).toMatch(/^NETCO-BATCH-/);
    expect(uploadRes.body.paymentCount).toBe(2);

    // 5. Before next morning (autoProcess=false): fetch-results reports ready=false
    const earlyRes = await request(app.getHttpServer())
      .post(`/biller-batches/netco/${batchId}/fetch-results`)
      .expect(200);
    expect(earlyRes.body.ready).toBe(false);
    expect(applyBillerResult).not.toHaveBeenCalled();

    // 6. Simulate next morning via NetCo /__control/process
    await fetch(`${netCoUrl}/__control/process`, { method: 'POST' });

    const morningRes = await request(app.getHttpServer())
      .post(`/biller-batches/netco/${batchId}/fetch-results`)
      .expect(200);
    expect(morningRes.body.ready).toBe(true);
    expect(morningRes.body.totalRows).toBe(2);
    expect(morningRes.body.applied).toBe(2);

    expect(applyBillerResult).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: 'PL-NETCO-001',
        outcome: 'COMPLETED',
        source: 'SETTLEMENT',
      }),
    );
    expect(applyBillerResult).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: 'PL-NETCO-002',
        outcome: 'FAILED',
        source: 'SETTLEMENT',
      }),
    );

    // 7. Verify Swagger documents all 4 NetCo batch endpoints
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('PayLink API').setVersion('0.0.1').build(),
    );
    expect(document.paths['/biller-batches/netco/pending']?.get).toBeDefined();
    expect(document.paths['/biller-batches/netco/upload']?.post).toBeDefined();
    expect(
      document.paths['/biller-batches/netco/{batchId}/fetch-results']?.post,
    ).toBeDefined();
    expect(
      document.paths['/biller-batches/netco/import-results']?.post,
    ).toBeDefined();

    await app.close();
  });
});
