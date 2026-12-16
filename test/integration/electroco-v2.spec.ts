import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { Money } from '../../src/lib/utils/money';
import { FetchHttpClient } from '../../src/pkg/http-client/fetch-http-client';
import { ElectroCoAdapter } from '../../src/app/biller-integration/adapter/electroco/electroco.adapter';
import { BillerResilienceService } from '../../src/app/biller-integration/service/resilience.service';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createElectroCoServer } = require('../../mock-billers/electroco/server');

/**
 * Integration test verifying the ElectroCo API v2 Change Request (Brief 2.4):
 *  - Renamed fields (meter_id, client_tx_id, amount_piasters, settlement_state)
 *  - Exact integer piasters (350.00 EGP <-> 35000 piasters, zero floats)
 *  - Mandatory HMAC-SHA256 signature verification on every request
 *  - Zero changes outside src/app/biller-integration/adapter/electroco/
 */
describe('ElectroCo API v2 Change Request Integration', () => {
  const signingSecret = 'phase2_electroco_v2_secret';
  let mockInstance: ReturnType<typeof createElectroCoServer>;
  let baseUrl: string;

  beforeAll(async () => {
    mockInstance = createElectroCoServer({
      defaultDelayMs: 0,
      signingSecret,
    });
    await new Promise<void>((resolve) =>
      mockInstance.server.listen(0, '127.0.0.1', () => resolve()),
    );
    baseUrl = `http://127.0.0.1:${(mockInstance.server.address() as AddressInfo).port}`;
  });

  beforeEach(async () => {
    await fetch(`${baseUrl}/__control/reset`, { method: 'POST' });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) =>
      mockInstance.server.close(() => resolve()),
    );
  });

  function makeAdapter(apiVersion: 'v1' | 'v2', secret = signingSecret) {
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'billers') {
          return {
            electrocoUrl: baseUrl,
            electrocoApiVersion: apiVersion,
            electrocoSigningSecret: secret,
            timeoutSeconds: 10,
          };
        }
        return undefined;
      }),
    } as unknown as ConfigService;

    return new ElectroCoAdapter(
      configService,
      new FetchHttpClient(),
      new BillerResilienceService(),
    );
  }

  it('completes signed v2 inquiry, payment in piasters, and status query end-to-end', async () => {
    const adapter = makeAdapter('v2');

    const inquiry = await adapter.inquire({
      billerCode: 'electroco',
      serviceCode: 'electricity',
      billIdentifier: '123456',
    });
    expect(inquiry.billAmount.toDecimalString()).toBe('350.00');
    expect(inquiry.billAmount.toPiasters()).toBe(35000n);

    const payment = await adapter.pay(
      'PAY-V2-E2E-1',
      {
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: '123456',
      },
      inquiry.billAmount,
    );
    expect(payment.status).toBe('COMPLETED');
    expect(payment.billerReference).toMatch(/^ELECTRO-V2-TX-/);

    const status = await adapter.queryStatus('PAY-V2-E2E-1');
    expect(status.status).toBe('COMPLETED');
    expect(status.billerReference).toBe(payment.billerReference);

    // Verify wire payload used integer piasters (35000) and v2 field names
    const reqLogRes = await fetch(`${baseUrl}/__control/requests`);
    const reqLog = (await reqLogRes.json()) as {
      requests: Array<{ path: string; body?: Record<string, unknown> }>;
    };
    const payCall = reqLog.requests.find((r) => r.path === '/v2/settlements');
    expect(payCall?.body).toEqual({
      client_tx_id: 'PAY-V2-E2E-1',
      meter_id: '123456',
      amount_piasters: 35000,
    });
  });

  it('rejects requests signed with an invalid HMAC secret (401 INVALID_SIGNATURE)', async () => {
    const badAdapter = makeAdapter('v2', 'wrong_secret');

    const result = await badAdapter.pay(
      'PAY-V2-BADSIG',
      {
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: '123456',
      },
      Money.fromDecimalString('100.00'),
    );

    expect(result).toEqual({
      status: 'FAILED',
      failureReason: 'Electricity provider rejected request signature',
    });
  });

  it('keeps ElectroCo v1 fully working when ELECTROCO_API_VERSION=v1', async () => {
    const v1Adapter = makeAdapter('v1');
    const result = await v1Adapter.pay(
      'PAY-V1-STILL-WORKS',
      {
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: '123456',
      },
      Money.fromDecimalString('350.00'),
    );

    expect(result.status).toBe('COMPLETED');
    expect(result.billerReference).toMatch(/^ELECTRO-TX-/);
  });
});
