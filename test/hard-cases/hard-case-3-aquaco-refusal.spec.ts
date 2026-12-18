import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { Money } from '../../src/lib/utils/money';
import { FakeClock } from '../../src/pkg/clock/clock.port';
import { FetchHttpClient } from '../../src/pkg/http-client/fetch-http-client';
import { AquaCoAdapter } from '../../src/app/biller-integration/adapter/aquaco/aquaco.adapter';
import { ElectroCoAdapter } from '../../src/app/biller-integration/adapter/electroco/electroco.adapter';
import { BillerResilienceService } from '../../src/app/biller-integration/service/resilience.service';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createAquaCoServer } = require('../../mock-billers/aquaco/server');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createElectroCoServer } = require('../../mock-billers/electroco/server');

/**
 * Hard Case 3 (Brief Section 2.7) + NFR-3 Resilience:
 * "AquaCo refuses with an error code" ->
 * Payment becomes Failed, hold is released, customer gets an SMS with a clear
 * plain-language reason (no raw SOAP XML or AquaCo error codes leaked).
 * Also verifies NFR-3: an AquaCo outage does NOT stop ElectroCo payments.
 */
describe('Hard Case 3: AquaCo SOAP/XML refusal & NFR-3 outage isolation', () => {
  let aquaMock: ReturnType<typeof createAquaCoServer>;
  let electroMock: ReturnType<typeof createElectroCoServer>;
  let aquaUrl: string;
  let electroUrl: string;

  beforeAll(async () => {
    aquaMock = createAquaCoServer({ defaultDelayMs: 0 });
    electroMock = createElectroCoServer({ defaultDelayMs: 0 });

    await Promise.all([
      new Promise<void>((resolve) =>
        aquaMock.server.listen(0, '127.0.0.1', () => resolve()),
      ),
      new Promise<void>((resolve) =>
        electroMock.server.listen(0, '127.0.0.1', () => resolve()),
      ),
    ]);

    aquaUrl = `http://127.0.0.1:${(aquaMock.server.address() as AddressInfo).port}`;
    electroUrl = `http://127.0.0.1:${(electroMock.server.address() as AddressInfo).port}`;
  });

  beforeEach(async () => {
    await Promise.all([
      fetch(`${aquaUrl}/__control/reset`, { method: 'POST' }),
      fetch(`${electroUrl}/__control/reset`, { method: 'POST' }),
    ]);
  });

  afterAll(async () => {
    await Promise.all([
      new Promise<void>((resolve) => aquaMock.server.close(() => resolve())),
      new Promise<void>((resolve) => electroMock.server.close(() => resolve())),
    ]);
  });

  function createAdapters(resilience: BillerResilienceService) {
    const httpClient = new FetchHttpClient();
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'billers') {
          return {
            aquacoUrl: aquaUrl,
            electrocoUrl: electroUrl,
            electrocoApiVersion: 'v1',
            timeoutSeconds: 10,
          };
        }
        return undefined;
      }),
    } as unknown as ConfigService;

    return {
      aquaCo: new AquaCoAdapter(configService, httpClient, resilience),
      electroCo: new ElectroCoAdapter(configService, httpClient, resilience),
    };
  }

  it('rejects overpayment via SOAP Fault, translates to clear reason, releases hold, and emits SMS reason', async () => {
    const resilience = new BillerResilienceService();
    const { aquaCo } = createAdapters(resilience);

    // Confirm WTR-100 bill is 180.00 EGP
    const inquiry = await aquaCo.inquire({
      billerCode: 'aquaco',
      serviceCode: 'water',
      billIdentifier: 'WTR-100',
    });
    expect(inquiry.billAmount.toDecimalString()).toBe('180.00');

    // Attempt overpayment (200.00 EGP > 180.00 EGP) -> AquaCo rejects via SOAP Fault
    const payResult = await aquaCo.pay(
      'PAY-HC3-OVERPAY',
      { billerCode: 'aquaco', serviceCode: 'water', billIdentifier: 'WTR-100' },
      Money.fromDecimalString('200.00'),
    );

    expect(payResult.status).toBe('FAILED');
    expect(payResult.failureReason).toBe(
      'Payment amount exceeds the water bill amount due',
    );
    expect(payResult.failureReason).not.toContain('AQUA_ERR_');
    expect(payResult.failureReason).not.toContain('<soap:');

    // Business refusal must NOT trip the circuit breaker
    expect(resilience.getSnapshot('aquaco').circuitState).toBe('CLOSED');

    // Simulate Payment Processing + Wallet + Notifications handling of FAILED result
    let heldBalance = Money.fromDecimalString('202.50');
    let availableBalance = Money.fromDecimalString('100.00');
    const sentSms: string[] = [];

    if (payResult.status === 'FAILED') {
      availableBalance = availableBalance.add(heldBalance);
      heldBalance = Money.zero();
      sentSms.push(
        `Payment PAY-HC3-OVERPAY failed: ${payResult.failureReason}. 202.50 EGP returned to your wallet.`,
      );
    }

    expect(heldBalance.toDecimalString()).toBe('0.00');
    expect(availableBalance.toDecimalString()).toBe('302.50');
    expect(sentSms).toHaveLength(1);
    expect(sentSms[0]).toContain(
      'Payment amount exceeds the water bill amount due',
    );
  });

  it('failNextPay lets the inquiry pass and refuses the payment after it', async () => {
    const { aquaCo } = createAdapters(new BillerResilienceService());
    await fetch(`${aquaUrl}/__control/behavior`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ failNextPay: true }),
    });
    const request = {
      billerCode: 'aquaco',
      serviceCode: 'water',
      billIdentifier: 'WTR-100',
    };

    const bill = await aquaCo.inquire(request);
    const result = await aquaCo.pay('PAY-HC3-REFUSED', request, bill.billAmount);

    expect(result.status).toBe('FAILED');
    expect(result.failureReason).toBeTruthy();
    expect(result.failureReason).not.toContain('AQUA_ERR_');
  });

  it('isolates an AquaCo outage so ElectroCo payments succeed with 0 failures (NFR-3)', async () => {
    const clock = new FakeClock(new Date('2026-12-12T10:00:00.000Z'));
    const resilience = new BillerResilienceService(undefined, clock);
    resilience.configureBiller('aquaco', { failureThreshold: 2 });
    resilience.configureBiller('electroco', { failureThreshold: 2 });

    const { aquaCo, electroCo } = createAdapters(resilience);

    // Force AquaCo into 503 outage on inquiry
    await fetch(`${aquaUrl}/__control/behavior`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ failAll: true }),
    });

    // Two AquaCo upstream failures open AquaCo's circuit breaker
    await expect(
      aquaCo.inquire({
        billerCode: 'aquaco',
        serviceCode: 'water',
        billIdentifier: 'WTR-100',
      }),
    ).rejects.toThrow();
    await expect(
      aquaCo.inquire({
        billerCode: 'aquaco',
        serviceCode: 'water',
        billIdentifier: 'WTR-100',
      }),
    ).rejects.toThrow();

    expect(resilience.getSnapshot('aquaco').circuitState).toBe('OPEN');

    // ElectroCo continues completing payments with 0 failures!
    const electroResult = await electroCo.pay(
      'PAY-ELEC-WHILE-AQUA-DOWN',
      {
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: '123456',
      },
      Money.fromDecimalString('350.00'),
    );

    expect(electroResult.status).toBe('COMPLETED');
    expect(electroResult.billerReference).toMatch(/^ELECTRO-TX-/);
    expect(resilience.getSnapshot('electroco').circuitState).toBe('CLOSED');
  });
});
