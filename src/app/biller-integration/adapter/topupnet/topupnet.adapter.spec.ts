import { ConfigService } from '@nestjs/config';
import { Money } from '../../../../lib/utils/money';
import {
  HttpClientPort,
  HttpTimeoutError,
} from '../../../../pkg/http-client/http-client.port';
import { BillerResilienceService } from '../../service/resilience.service';
import { TopUpNetAdapter } from './topupnet.adapter';

describe('TopUpNetAdapter (Async REST JSON)', () => {
  let httpRequest: jest.Mock;
  let resilience: BillerResilienceService;
  let adapter: TopUpNetAdapter;

  beforeEach(() => {
    httpRequest = jest.fn();
    const httpClient: HttpClientPort = { request: httpRequest };
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'billers') return { topupnetUrl: 'http://topupnet:4003' };
        if (key === 'app') return { port: 3000 };
        return undefined;
      }),
    } as unknown as ConfigService;
    resilience = new BillerResilienceService();
    adapter = new TopUpNetAdapter(configService, httpClient, resilience);
  });

  it('returns ACCEPTED on async 202 response and includes callbackUrl', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 202,
      headers: {},
      body: JSON.stringify({
        status: 'accepted',
        transactionId: 'TOPUP-TX-8001',
      }),
    });

    const result = await adapter.pay(
      'PAY-TOPUP-1',
      {
        billerCode: 'topupnet',
        serviceCode: 'mobile',
        billIdentifier: '01012345678',
      },
      Money.fromDecimalString('100.00'),
    );

    expect(result).toEqual({
      status: 'ACCEPTED',
      billerReference: 'TOPUP-TX-8001',
    });
    const sentBody = JSON.parse(httpRequest.mock.calls[0][0].body as string);
    expect(sentBody.callbackUrl).toContain('/callbacks/topupnet');
    expect(sentBody.amount).toBe('100.00');
  });

  it('returns TIMEOUT when TopUpNet does not answer within timeout', async () => {
    httpRequest.mockRejectedValueOnce(
      new HttpTimeoutError('http://topupnet:4003/api/topup', 10_000),
    );

    const result = await adapter.pay(
      'PAY-TOPUP-SLOW',
      {
        billerCode: 'topupnet',
        serviceCode: 'mobile',
        billIdentifier: '01012345678',
      },
      Money.fromDecimalString('50.00'),
    );

    expect(result.status).toBe('TIMEOUT');
  });

  it('maps queryStatus across success, failed, accepted, and 404', async () => {
    httpRequest
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: JSON.stringify({ status: 'success', transactionId: 'T1' }),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: JSON.stringify({ status: 'failed', reason: 'Barred' }),
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: JSON.stringify({ status: 'accepted', transactionId: 'T3' }),
      })
      .mockResolvedValueOnce({ status: 404, headers: {}, body: '{}' });

    expect(await adapter.queryStatus('R1')).toEqual({
      status: 'COMPLETED',
      billerReference: 'T1',
    });
    expect(await adapter.queryStatus('R2')).toEqual({
      status: 'FAILED',
      failureReason: 'Barred',
    });
    expect(await adapter.queryStatus('R3')).toEqual({
      status: 'PENDING',
      billerReference: 'T3',
    });
    expect((await adapter.queryStatus('R4')).status).toBe('UNKNOWN');
  });
});
