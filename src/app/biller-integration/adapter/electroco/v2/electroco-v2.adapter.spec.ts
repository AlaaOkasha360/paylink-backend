import { Money } from '../../../../../lib/utils/money';
import {
  HttpClientPort,
  HttpTimeoutError,
} from '../../../../../pkg/http-client/http-client.port';
import { BillerErrorCode } from '../../../enum/biller-error-code.enum';
import { BillerResilienceService } from '../../../service/resilience.service';
import {
  ElectroCoV2Adapter,
  signElectroCoV2Request,
} from './electroco-v2.adapter';

describe('ElectroCoV2Adapter (piasters + renamed fields + HMAC signature)', () => {
  let httpRequest: jest.Mock;
  let resilience: BillerResilienceService;
  let adapter: ElectroCoV2Adapter;
  const secret = 'test_v2_hmac_secret';
  const fixedNow = () => new Date('2026-12-12T14:00:00.000Z');

  beforeEach(() => {
    httpRequest = jest.fn();
    const httpClient: HttpClientPort = { request: httpRequest };
    resilience = new BillerResilienceService();
    adapter = new ElectroCoV2Adapter(
      'http://electroco:4001',
      secret,
      httpClient,
      resilience,
      fixedNow,
    );
  });

  it('sends signed GET /v2/accounts/:meterId/invoice and converts amount_piasters into exact Money', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 200,
      headers: {},
      body: JSON.stringify({
        meter_id: '123456',
        amount_piasters: 35000,
        subscriber_name: 'Sara Ahmed',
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

    const sentReq = httpRequest.mock.calls[0][0];
    const expectedSig = signElectroCoV2Request(
      secret,
      'GET',
      '/v2/accounts/123456/invoice',
      '2026-12-12T14:00:00.000Z',
      '',
    );
    expect(sentReq.headers['X-ElectroCo-Signature']).toBe(expectedSig);
    expect(sentReq.headers['X-ElectroCo-Timestamp']).toBe(
      '2026-12-12T14:00:00.000Z',
    );
  });

  it('sends signed POST /v2/settlements with exact integer amount_piasters and renamed fields', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 200,
      headers: {},
      body: JSON.stringify({
        settlement_state: 'SETTLED',
        provider_tx_id: 'ELECTRO-V2-2001',
      }),
    });

    const result = await adapter.pay(
      'PAY-V2-001',
      {
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: '123456',
      },
      Money.fromDecimalString('350.75'),
    );

    expect(result).toEqual({
      status: 'COMPLETED',
      billerReference: 'ELECTRO-V2-2001',
    });

    const sentReq = httpRequest.mock.calls[0][0];
    const parsedBody = JSON.parse(sentReq.body as string);
    expect(parsedBody).toEqual({
      client_tx_id: 'PAY-V2-001',
      meter_id: '123456',
      amount_piasters: 35075,
    });

    const expectedSig = signElectroCoV2Request(
      secret,
      'POST',
      '/v2/settlements',
      '2026-12-12T14:00:00.000Z',
      sentReq.body as string,
    );
    expect(sentReq.headers['X-ElectroCo-Signature']).toBe(expectedSig);
  });

  it('translates v2 decline codes, handles timeouts, and maps v2 queryStatus states', async () => {
    httpRequest
      .mockResolvedValueOnce({
        status: 401,
        headers: {},
        body: JSON.stringify({
          settlement_state: 'DECLINED',
          decline_code: 'INVALID_SIGNATURE',
        }),
      })
      .mockRejectedValueOnce(
        new HttpTimeoutError('http://electroco:4001/v2/settlements', 10_000),
      )
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: JSON.stringify({
          settlement_state: 'SETTLED',
          provider_tx_id: 'ELECTRO-V2-9',
        }),
      })
      .mockResolvedValueOnce({
        status: 404,
        headers: {},
        body: JSON.stringify({ decline_code: 'METER_NOT_FOUND' }),
      });

    const badSig = await adapter.pay(
      'P-SIG',
      { billerCode: 'electroco', serviceCode: 'electricity', billIdentifier: '123456' },
      Money.fromDecimalString('10.00'),
    );
    expect(badSig).toEqual({
      status: 'FAILED',
      failureReason: 'Electricity provider rejected request signature',
    });

    const timedOut = await adapter.pay(
      'P-TIME',
      { billerCode: 'electroco', serviceCode: 'electricity', billIdentifier: '123456' },
      Money.fromDecimalString('10.00'),
    );
    expect(timedOut.status).toBe('TIMEOUT');

    expect(await adapter.queryStatus('P-OK')).toEqual({
      status: 'COMPLETED',
      billerReference: 'ELECTRO-V2-9',
    });

    await expect(
      adapter.inquire({
        billerCode: 'electroco',
        serviceCode: 'electricity',
        billIdentifier: 'INVALID',
      }),
    ).rejects.toMatchObject({ code: BillerErrorCode.INVALID_SUBSCRIBER });
  });
});
