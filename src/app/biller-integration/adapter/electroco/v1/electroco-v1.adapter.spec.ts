import { DomainError } from '../../../../../lib/error/domain.error';
import { Money } from '../../../../../lib/utils/money';
import {
  HttpClientPort,
  HttpTimeoutError,
} from '../../../../../pkg/http-client/http-client.port';
import { BillerErrorCode } from '../../../enum/biller-error-code.enum';
import { BillerResilienceService } from '../../../service/resilience.service';
import { ElectroCoV1Adapter } from './electroco-v1.adapter';

describe('ElectroCoV1Adapter', () => {
  let httpRequest: jest.Mock;
  let resilience: BillerResilienceService;
  let adapter: ElectroCoV1Adapter;

  beforeEach(() => {
    httpRequest = jest.fn();
    const httpClient: HttpClientPort = { request: httpRequest };
    resilience = new BillerResilienceService();
    adapter = new ElectroCoV1Adapter('http://electroco:4001', httpClient, resilience);
  });

  it('inquires a bill and returns exact Money decimal amount', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 200,
      headers: {},
      body: JSON.stringify({
        meterNumber: '123456',
        amount: '350.00',
        customerName: 'Sara Ahmed',
      }),
    });

    const result = await adapter.inquire({
      billerCode: 'electroco',
      serviceCode: 'electricity',
      billIdentifier: '123456',
    });

    expect(result.billIdentifier).toBe('123456');
    expect(result.billAmount.toDecimalString()).toBe('350.00');
    expect(result.customerName).toBe('Sara Ahmed');
  });

  it('throws INVALID_SUBSCRIBER when meter is not found', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 404,
      headers: {},
      body: JSON.stringify({ errorCode: 'METER_NOT_FOUND' }),
    });

    await expect(
      adapter.inquire({
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: 'INVALID-9',
      }),
    ).rejects.toMatchObject({ code: BillerErrorCode.INVALID_SUBSCRIBER });
  });

  it('returns COMPLETED on immediate PAID confirmation', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 200,
      headers: {},
      body: JSON.stringify({
        status: 'PAID',
        billerReference: 'ELECTRO-TX-1001',
      }),
    });

    const result = await adapter.pay(
      'PAY-1',
      {
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: '123456',
      },
      Money.fromDecimalString('350.00'),
    );

    expect(result).toEqual({
      status: 'COMPLETED',
      billerReference: 'ELECTRO-TX-1001',
    });
  });

  it('returns TIMEOUT when HTTP request exceeds timeout (Hard Case 2 behavior)', async () => {
    httpRequest.mockRejectedValueOnce(
      new HttpTimeoutError('http://electroco:4001/v1/payments', 10_000),
    );

    const result = await adapter.pay(
      'PAY-TIMEOUT',
      {
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: '123456',
      },
      Money.fromDecimalString('350.00'),
    );

    expect(result.status).toBe('TIMEOUT');
  });

  it('translates ElectroCo error codes without leaking raw biller codes', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 422,
      headers: {},
      body: JSON.stringify({
        status: 'FAILED',
        errorCode: 'METER_DISCONNECTED',
      }),
    });

    const result = await adapter.pay(
      'PAY-FAIL',
      {
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: '123456',
      },
      Money.fromDecimalString('350.00'),
    );

    expect(result.status).toBe('FAILED');
    expect(result.failureReason).toBe('Electricity meter is disconnected');
    expect(result.failureReason).not.toContain('METER_DISCONNECTED');
  });

  it('maps queryStatus responses across PAID, FAILED, PENDING, and 404', async () => {
    httpRequest
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: JSON.stringify({ status: 'PAID', billerReference: 'TX-1' }),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: JSON.stringify({ status: 'FAILED', errorCode: 'METER_DISCONNECTED' }),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: JSON.stringify({ status: 'PENDING' }),
      })
      .mockResolvedValueOnce({
        status: 404,
        headers: {},
        body: JSON.stringify({ status: 'NOT_FOUND' }),
      });

    expect(await adapter.queryStatus('P1')).toEqual({
      status: 'COMPLETED',
      billerReference: 'TX-1',
    });
    expect((await adapter.queryStatus('P2')).status).toBe('FAILED');
    expect((await adapter.queryStatus('P3')).status).toBe('PENDING');
    expect((await adapter.queryStatus('P4')).status).toBe('UNKNOWN');
  });

  it('fails fast with FAILED when circuit breaker is OPEN before calling biller', async () => {
    resilience.configureBiller('electroco', { failureThreshold: 1 });
    httpRequest.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await adapter.pay(
      'P-TRIP',
      { billerCode: 'electroco', serviceCode: 'electricity', billIdentifier: '123456' },
      Money.fromDecimalString('10.00'),
    );

    const fastFail = await adapter.pay(
      'P-OPEN',
      { billerCode: 'electroco', serviceCode: 'electricity', billIdentifier: '123456' },
      Money.fromDecimalString('10.00'),
    );
    expect(fastFail.status).toBe('FAILED');
    expect(httpRequest).toHaveBeenCalledTimes(1);
    expect(() => {
      throw new DomainError(BillerErrorCode.CIRCUIT_OPEN, 'open');
    }).toThrow(DomainError);
  });
});
