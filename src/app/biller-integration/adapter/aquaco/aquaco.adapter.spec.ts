import { ConfigService } from '@nestjs/config';
import { Money } from '../../../../lib/utils/money';
import {
  HttpClientPort,
  HttpTimeoutError,
} from '../../../../pkg/http-client/http-client.port';
import { BillerErrorCode } from '../../enum/biller-error-code.enum';
import { BillerResilienceService } from '../../service/resilience.service';
import { AquaCoAdapter } from './aquaco.adapter';

describe('AquaCoAdapter (SOAP/XML)', () => {
  let httpRequest: jest.Mock;
  let resilience: BillerResilienceService;
  let adapter: AquaCoAdapter;

  beforeEach(() => {
    httpRequest = jest.fn();
    const httpClient: HttpClientPort = { request: httpRequest };
    const configService = {
      get: jest.fn().mockReturnValue({ aquacoUrl: 'http://aquaco:4002' }),
    } as unknown as ConfigService;
    resilience = new BillerResilienceService();
    adapter = new AquaCoAdapter(configService, httpClient, resilience);
  });

  it('sends SOAP XML inquiry and parses AmountDue into exact Money', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 200,
      headers: {},
      body: `<soap:Envelope><soap:Body><InquireWaterBillResponse>
        <SubscriberNumber>WTR-100</SubscriberNumber>
        <AmountDue>180.00</AmountDue>
        <CustomerName>Omar Hassan</CustomerName>
      </InquireWaterBillResponse></soap:Body></soap:Envelope>`,
    });

    const result = await adapter.inquire({
      billerCode: 'aquaco',
      serviceCode: 'water',
      billIdentifier: 'WTR-100',
    });

    expect(result.billAmount.toDecimalString()).toBe('180.00');
    expect(result.customerName).toBe('Omar Hassan');
    expect(httpRequest.mock.calls[0][0].body).toContain(
      '<SubscriberNumber>WTR-100</SubscriberNumber>',
    );
  });

  it('translates SOAP Fault AQUA_ERR_OVERPAYMENT into clean human-readable failureReason (Hard Case 3)', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 400,
      headers: {},
      body: `<soap:Envelope><soap:Body><soap:Fault>
        <faultcode>AQUA_ERR_OVERPAYMENT</faultcode>
        <faultstring>Payment amount 200.00 exceeds bill due 180.00</faultstring>
      </soap:Fault></soap:Body></soap:Envelope>`,
    });

    const result = await adapter.pay(
      'PAY-OVER',
      { billerCode: 'aquaco', serviceCode: 'water', billIdentifier: 'WTR-100' },
      Money.fromDecimalString('200.00'),
    );

    expect(result.status).toBe('FAILED');
    expect(result.failureReason).toBe(
      'Payment amount exceeds the water bill amount due',
    );
    expect(result.failureReason).not.toContain('AQUA_ERR_OVERPAYMENT');
    expect(result.failureReason).not.toContain('<soap:');
  });

  it('returns COMPLETED with ReceiptNumber on CONFIRMED SOAP response', async () => {
    httpRequest.mockResolvedValueOnce({
      status: 200,
      headers: {},
      body: `<soap:Envelope><soap:Body><PayWaterBillResponse>
        <ResultStatus>CONFIRMED</ResultStatus>
        <ReceiptNumber>AQUA-TX-5001</ReceiptNumber>
      </PayWaterBillResponse></soap:Body></soap:Envelope>`,
    });

    const result = await adapter.pay(
      'PAY-WTR',
      { billerCode: 'aquaco', serviceCode: 'water', billIdentifier: 'WTR-100' },
      Money.fromDecimalString('180.00'),
    );

    expect(result).toEqual({
      status: 'COMPLETED',
      billerReference: 'AQUA-TX-5001',
    });
  });

  it('returns TIMEOUT on HTTP timeout and maps inquiry 404 to INVALID_SUBSCRIBER', async () => {
    httpRequest
      .mockRejectedValueOnce(
        new HttpTimeoutError('http://aquaco:4002/soap/water', 10_000),
      )
      .mockResolvedValueOnce({
        status: 404,
        headers: {},
        body: '<soap:Fault><faultcode>AQUA_ERR_SUBSCRIBER_NOT_FOUND</faultcode></soap:Fault>',
      });

    const payRes = await adapter.pay(
      'PAY-SLOW',
      { billerCode: 'aquaco', serviceCode: 'water', billIdentifier: 'WTR-100' },
      Money.fromDecimalString('180.00'),
    );
    expect(payRes.status).toBe('TIMEOUT');

    await expect(
      adapter.inquire({
        billerCode: 'aquaco',
        serviceCode: 'water',
        billIdentifier: 'INVALID-1',
      }),
    ).rejects.toMatchObject({ code: BillerErrorCode.INVALID_SUBSCRIBER });
  });

  it('maps queryStatus across CONFIRMED, REJECTED, and NOT_FOUND', async () => {
    httpRequest
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: '<QueryWaterPaymentResponse><ResultStatus>CONFIRMED</ResultStatus><ReceiptNumber>AQUA-TX-9</ReceiptNumber></QueryWaterPaymentResponse>',
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: '<QueryWaterPaymentResponse><ResultStatus>REJECTED</ResultStatus><Reason>Suspended</Reason></QueryWaterPaymentResponse>',
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: '<QueryWaterPaymentResponse><ResultStatus>NOT_FOUND</ResultStatus></QueryWaterPaymentResponse>',
      });

    expect(await adapter.queryStatus('P1')).toEqual({
      status: 'COMPLETED',
      billerReference: 'AQUA-TX-9',
    });
    expect(await adapter.queryStatus('P2')).toEqual({
      status: 'FAILED',
      failureReason: 'Suspended',
    });
    expect((await adapter.queryStatus('P3')).status).toBe('UNKNOWN');
  });
});
