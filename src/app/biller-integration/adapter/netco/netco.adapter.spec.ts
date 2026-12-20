import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { DomainError } from '../../../../lib/error/domain.error';
import { Money } from '../../../../lib/utils/money';
import {
  HttpTimeoutError,
  type HttpClientPort,
} from '../../../../pkg/http-client/http-client.port';
import type { PaymentResultPort } from '../../../payment-processing/interface/payment-result.port';
import { BillerResilienceService } from '../../service/resilience.service';
import { NetCoBatchController } from './netco-batch.controller';
import {
  buildNetCoUploadCsv,
  parseNetCoResultCsv,
} from './netco-csv.codec';
import { NetCoAdapter } from './netco.adapter';

describe('NetCoAdapter & CSV codec (Daily Batch CSV)', () => {
  let httpClient: { request: jest.Mock };
  let resilience: BillerResilienceService;
  let applyBillerResult: jest.Mock;
  let paymentResultPort: PaymentResultPort;
  let configService: ConfigService;
  let adapter: NetCoAdapter;

  beforeEach(() => {
    httpClient = { request: jest.fn() };
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'billers') {
          return { netcoUrl: 'http://netco:4004', timeoutSeconds: 10 };
        }
        return undefined;
      }),
    } as unknown as ConfigService;
    resilience = new BillerResilienceService(configService);
    applyBillerResult = jest.fn().mockResolvedValue('APPLIED');
    paymentResultPort = { applyBillerResult };
    adapter = new NetCoAdapter(
      configService,
      httpClient as unknown as HttpClientPort,
      resilience,
      paymentResultPort,
    );
  });

  describe('inquire (no live inquiry)', () => {
    it('returns a local inquiry preview with zero outbound HTTP calls', async () => {
      const result = await adapter.inquire({
        billerCode: 'netco',
        serviceCode: 'INTERNET',
        billIdentifier: 'NET-5510',
        fields: { amount: '250.00' },
      });

      expect(httpClient.request).not.toHaveBeenCalled();
      expect(result.billIdentifier).toBe('NET-5510');
      expect(result.billAmount.toDecimalString()).toBe('250.00');
    });

    it('defaults to 200.00 EGP when fields.amount is omitted and rejects invalid subscribers or amounts', async () => {
      const defaultResult = await adapter.inquire({
        billerCode: 'netco',
        serviceCode: 'INTERNET',
        billIdentifier: 'NET-1001',
      });
      expect(defaultResult.billAmount.toDecimalString()).toBe('200.00');

      await expect(
        adapter.inquire({
          billerCode: 'netco',
          serviceCode: 'INTERNET',
          billIdentifier: 'INVALID-99',
        }),
      ).rejects.toThrow(DomainError);

      await expect(
        adapter.inquire({
          billerCode: 'netco',
          serviceCode: 'INTERNET',
          billIdentifier: 'NET-1001',
          fields: { amount: '0.00' },
        }),
      ).rejects.toThrow(DomainError);

      await expect(
        adapter.inquire({
          billerCode: 'netco',
          serviceCode: 'INTERNET',
          billIdentifier: 'NET-1001',
          fields: { amount: 'not-a-number' },
        }),
      ).rejects.toThrow(DomainError);
    });
  });

  describe('pay, uploadDailyBatch, fetchBatchResults, and queryStatus', () => {
    it('queues payments idempotently, uploads a daily CSV batch, and applies result CSV rows via PaymentResultPort', async () => {
      const pay1 = await adapter.pay(
        'PL-NET-1',
        { billerCode: 'netco', serviceCode: 'INTERNET', billIdentifier: 'NET-100' },
        Money.fromDecimalString('180.00'),
      );
      // Duplicate pay call with same reference does not duplicate queue row
      await adapter.pay(
        'PL-NET-1',
        { billerCode: 'netco', serviceCode: 'INTERNET', billIdentifier: 'NET-100' },
        Money.fromDecimalString('180.00'),
      );
      const pay2 = await adapter.pay(
        'PL-NET-2',
        { billerCode: 'netco', serviceCode: 'INTERNET', billIdentifier: 'SUSPENDED-200' },
        Money.fromDecimalString('250.00'),
      );

      expect(pay1.status).toBe('ACCEPTED');
      expect(pay2.status).toBe('ACCEPTED');
      expect(adapter.getPendingPayments()).toHaveLength(2);
      expect(await adapter.queryStatus('PL-NET-1')).toEqual({
        status: 'PENDING',
        billerReference: 'NETCO-QUEUED-PL-NET-1',
      });

      httpClient.request.mockResolvedValueOnce({
        status: 202,
        headers: {},
        body: JSON.stringify({
          batchId: 'NETCO-BATCH-101',
          status: 'PROCESSING',
          acceptedCount: 2,
          resultsUrl: '/batch/NETCO-BATCH-101/results',
        }),
      });

      const uploaded = await adapter.uploadDailyBatch();
      expect(uploaded.batchId).toBe('NETCO-BATCH-101');
      expect(uploaded.paymentCount).toBe(2);
      expect(uploaded.csv).toContain('payment_reference,subscriber_id,amount');
      expect(uploaded.csv).toContain('PL-NET-1,NET-100,180.00');
      expect(uploaded.csv).toContain('PL-NET-2,SUSPENDED-200,250.00');
      expect(adapter.getPendingPayments()).toHaveLength(0);

      // Overnight pending (202)
      httpClient.request.mockResolvedValueOnce({
        status: 202,
        headers: {},
        body: JSON.stringify({ batchId: 'NETCO-BATCH-101', status: 'PROCESSING' }),
      });
      const notReady = await adapter.fetchBatchResults('NETCO-BATCH-101');
      expect(notReady.ready).toBe(false);
      expect(applyBillerResult).not.toHaveBeenCalled();

      // Next morning result CSV ready (200)
      const resultCsv = [
        'payment_reference,subscriber_id,amount,status,biller_reference,failure_reason',
        'PL-NET-1,NET-100,180.00,COMPLETED,NETCO-TX-9001,',
        'PL-NET-2,SUSPENDED-200,250.00,FAILED,,Internet subscriber line is suspended',
      ].join('\n');

      httpClient.request.mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: resultCsv,
      });

      const summary = await adapter.fetchBatchResults('NETCO-BATCH-101');
      expect(summary.ready).toBe(true);
      expect(summary.totalRows).toBe(2);
      expect(summary.applied).toBe(2);
      expect(applyBillerResult).toHaveBeenNthCalledWith(1, {
        reference: 'PL-NET-1',
        outcome: 'COMPLETED',
        source: 'SETTLEMENT',
        billerReference: 'NETCO-TX-9001',
        reason: undefined,
      });
      expect(applyBillerResult).toHaveBeenNthCalledWith(2, {
        reference: 'PL-NET-2',
        outcome: 'FAILED',
        source: 'SETTLEMENT',
        billerReference: undefined,
        reason: 'Internet subscriber line is suspended',
      });
    });

    it('preserves queued payments if batch upload fails or times out', async () => {
      await adapter.pay(
        'PL-NET-ERR',
        { billerCode: 'netco', serviceCode: 'INTERNET', billIdentifier: 'NET-100' },
        Money.fromDecimalString('100.00'),
      );

      httpClient.request.mockRejectedValueOnce(
        new HttpTimeoutError('http://netco:4004/batch/upload', 10_000),
      );
      await expect(adapter.uploadDailyBatch()).rejects.toThrow(DomainError);
      expect(adapter.getPendingPayments()).toHaveLength(1);
    });

    it('queries remote batch payment status once uploaded', async () => {
      httpClient.request.mockResolvedValueOnce({
        status: 200,
        headers: {},
        body: JSON.stringify({
          paymentReference: 'PL-NET-9',
          status: 'COMPLETED',
          billerReference: 'NETCO-TX-9009',
        }),
      });
      expect(await adapter.queryStatus('PL-NET-9')).toEqual({
        status: 'COMPLETED',
        billerReference: 'NETCO-TX-9009',
      });

      httpClient.request.mockResolvedValueOnce({ status: 404, headers: {}, body: '{}' });
      expect(await adapter.queryStatus('PL-MISSING')).toEqual({ status: 'UNKNOWN' });
    });
  });

  describe('CSV codec & NetCoBatchController', () => {
    it('escapes commas/quotes and rejects malformed result CSVs', () => {
      const csv = buildNetCoUploadCsv([
        {
          paymentReference: 'PL-1',
          subscriberId: 'SUB,"1"',
          billAmount: Money.fromDecimalString('200.00'),
        },
      ]);
      expect(csv).toContain('"SUB,""1"""');

      const parsed = parseNetCoResultCsv(
        'payment_reference,subscriber_id,amount,status,biller_reference,failure_reason\n' +
          'PL-1,NET-1,200.00,FAILED,,"Line suspended, contact support"\n',
      );
      expect(parsed[0].failureReason).toBe('Line suspended, contact support');
      expect(parsed[0].amount.toDecimalString()).toBe('200.00');

      expect(() => parseNetCoResultCsv('only-header')).toThrow(DomainError);
      expect(() =>
        parseNetCoResultCsv('a,b,c\n1,2,3'),
      ).toThrow(DomainError);
      expect(() =>
        parseNetCoResultCsv(
          'payment_reference,subscriber_id,amount,status\nPL-1,NET-1,bad,COMPLETED',
        ),
      ).toThrow(DomainError);
      expect(() =>
        parseNetCoResultCsv(
          'payment_reference,subscriber_id,amount,status\nPL-1,NET-1,10.00,BOGUS',
        ),
      ).toThrow(DomainError);
    });

    it('validates empty CSV on NetCoBatchController.importResults and delegates valid requests', async () => {
      const controller = new NetCoBatchController(adapter);
      expect(() => controller.importResults({ csv: '   ' })).toThrow(
        BadRequestException,
      );

      const res = await controller.importResults({
        csv: 'payment_reference,subscriber_id,amount,status,biller_reference,failure_reason\nPL-IMP-1,NET-5,200.00,COMPLETED,NETCO-TX-1,\n',
      });
      expect(res.applied).toBe(1);
    });
  });
});
