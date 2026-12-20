import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PayLinkConfig } from '../../../../lib/config/app.config';
import { DI_TOKENS } from '../../../../lib/di/tokens';
import { DomainError } from '../../../../lib/error/domain.error';
import { Money } from '../../../../lib/utils/money';
import {
  HTTP_CLIENT_PORT,
  HttpTimeoutError,
} from '../../../../pkg/http-client/http-client.port';
import type { HttpClientPort } from '../../../../pkg/http-client/http-client.port';
import type { PaymentResultPort } from '../../../payment-processing/interface/payment-result.port';
import { BillerErrorCode } from '../../enum/biller-error-code.enum';
import type {
  BillerAdapter,
  BillerPaymentResult,
  BillerQueryResult,
  BillInquiryInput,
  BillInquiryResult,
} from '../../interface/biller-adapter.port';
import {
  BillerResilienceService,
  BillerTransientError,
} from '../../service/resilience.service';
import {
  buildNetCoUploadCsv,
  parseNetCoResultCsv,
} from './netco-csv.codec';
import type { NetCoBatchUploadRow } from './netco-csv.codec';

export interface PendingNetCoPayment {
  paymentReference: string;
  subscriberId: string;
  billAmount: string;
  queuedAt: string;
}

export interface NetCoBatchUploadSummary {
  batchId: string;
  status: string;
  paymentCount: number;
  resultsUrl: string;
  csv: string;
}

export interface NetCoBatchResultRowOutcome {
  paymentReference: string;
  status: 'COMPLETED' | 'FAILED' | 'PENDING';
  outcome: 'APPLIED' | 'IGNORED_DUPLICATE' | 'REJECTED_TRANSITION' | 'PENDING' | 'UNWIRED';
}

export interface NetCoBatchResultSummary {
  batchId?: string;
  ready: boolean;
  totalRows: number;
  applied: number;
  ignored: number;
  rejected: number;
  pending: number;
  rows: NetCoBatchResultRowOutcome[];
}

interface NetCoUploadResponseDto {
  batchId?: string;
  status?: string;
  acceptedCount?: number;
  resultsUrl?: string;
  message?: string;
}

interface NetCoPaymentStatusDto {
  paymentReference?: string;
  status?: string;
  billerReference?: string;
  failureReason?: string;
}

const DEFAULT_BATCH_INQUIRY_AMOUNT = '200.00';

/**
 * NetCo Adapter (Internet bills — Daily batch CSV file, no live inquiry).
 *
 * Brief §2.4:
 * - No live inquiry: inquire() makes zero outbound HTTP calls and validates
 *   the subscriber identifier locally (accepting customer-declared amount via
 *   input.fields?.amount, or defaulting to 200.00 EGP for inquiry previews).
 * - pay() queues the payment into the daily outbound batch and returns ACCEPTED
 *   so funds remain held in SENT_TO_BILLER until batch settlement.
 * - uploadDailyBatch() uploads the queued payments as a CSV file to NetCo.
 * - fetchBatchResults() / applyResultCsv() parses the next-morning result CSV
 *   and applies definitive outcomes through PaymentResultPort.
 */
@Injectable()
export class NetCoAdapter implements BillerAdapter {
  public readonly billerCode = 'netco';
  private readonly baseUrl: string;
  private readonly pendingQueue = new Map<
    string,
    { row: NetCoBatchUploadRow; queuedAt: string }
  >();

  constructor(
    configService: ConfigService,
    @Inject(HTTP_CLIENT_PORT) private readonly httpClient: HttpClientPort,
    private readonly resilience: BillerResilienceService,
    @Optional()
    @Inject(DI_TOKENS.PAYMENT_RESULT_PORT)
    private readonly paymentResultPort?: PaymentResultPort,
  ) {
    const billers = configService.get<PayLinkConfig['billers']>('billers');
    this.baseUrl = billers?.netcoUrl ?? 'http://netco:4004';
  }

  async inquire(input: BillInquiryInput): Promise<BillInquiryResult> {
    const subscriberId = input.billIdentifier?.trim();
    if (!subscriberId || subscriberId.toUpperCase().startsWith('INVALID')) {
      throw new DomainError(
        BillerErrorCode.INVALID_SUBSCRIBER,
        `Internet subscriber "${input.billIdentifier}" is invalid`,
      );
    }

    const declaredAmount = input.fields?.amount ?? DEFAULT_BATCH_INQUIRY_AMOUNT;
    let billAmount: Money;
    try {
      billAmount = Money.fromDecimalString(declaredAmount);
    } catch {
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        `Invalid NetCo bill amount "${declaredAmount}"`,
      );
    }
    if (!billAmount.isPositive()) {
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        'NetCo bill amount must be positive',
      );
    }

    return {
      billIdentifier: subscriberId,
      billAmount,
      customerName: 'NetCo Batch Internet (no live inquiry)',
    };
  }

  async pay(
    paymentReference: string,
    input: BillInquiryInput,
    billAmount: Money,
  ): Promise<BillerPaymentResult> {
    const subscriberId = input.billIdentifier?.trim();
    if (!subscriberId) {
      return {
        status: 'FAILED',
        failureReason: 'Internet subscriber identifier is required',
      };
    }

    if (!this.pendingQueue.has(paymentReference)) {
      this.pendingQueue.set(paymentReference, {
        row: {
          paymentReference,
          subscriberId,
          billAmount,
        },
        queuedAt: new Date().toISOString(),
      });
    }

    return {
      status: 'ACCEPTED',
      billerReference: `NETCO-QUEUED-${paymentReference}`,
    };
  }

  getPendingPayments(): PendingNetCoPayment[] {
    return Array.from(this.pendingQueue.values()).map((item) => ({
      paymentReference: item.row.paymentReference,
      subscriberId: item.row.subscriberId,
      billAmount: item.row.billAmount.toDecimalString(),
      queuedAt: item.queuedAt,
    }));
  }

  async uploadDailyBatch(): Promise<NetCoBatchUploadSummary> {
    if (this.pendingQueue.size === 0) {
      throw new DomainError(
        BillerErrorCode.BILLER_REJECTED,
        'No queued NetCo payments available to upload',
      );
    }

    const snapshot = Array.from(this.pendingQueue.entries());
    const rows = snapshot.map(([, item]) => item.row);
    const csv = buildNetCoUploadCsv(rows);

    let response;
    try {
      response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}/batch/upload`,
            method: 'POST',
            headers: {
              'Content-Type': 'text/csv; charset=utf-8',
              Accept: 'application/json',
            },
            body: csv,
            timeoutMs,
          });
          if (res.status >= 500) {
            throw new BillerTransientError(
              this.billerCode,
              `NetCo batch upload upstream error (${res.status})`,
            );
          }
          return res;
        },
      );
    } catch (error) {
      if (error instanceof HttpTimeoutError) {
        throw new DomainError(
          BillerErrorCode.BILLER_UNAVAILABLE,
          'NetCo batch upload timed out',
        );
      }
      throw error;
    }

    const payload = this.safeParseJson<NetCoUploadResponseDto>(response.body);
    if (response.status < 200 || response.status >= 300 || !payload?.batchId) {
      throw new DomainError(
        BillerErrorCode.BILLER_REJECTED,
        payload?.message ?? 'NetCo rejected the daily batch CSV upload',
      );
    }

    for (const [ref] of snapshot) {
      this.pendingQueue.delete(ref);
    }

    return {
      batchId: payload.batchId,
      status: payload.status ?? 'PROCESSING',
      paymentCount: rows.length,
      resultsUrl: payload.resultsUrl ?? `/batch/${payload.batchId}/results`,
      csv,
    };
  }

  async fetchBatchResults(batchId: string): Promise<NetCoBatchResultSummary> {
    const response = await this.resilience.execute(
      this.billerCode,
      async (timeoutMs) => {
        const res = await this.httpClient.request({
          url: `${this.baseUrl}/batch/${encodeURIComponent(batchId)}/results`,
          method: 'GET',
          headers: { Accept: 'text/csv, application/json' },
          timeoutMs,
        });
        if (res.status >= 500) {
          throw new BillerTransientError(
            this.billerCode,
            `NetCo batch results upstream error (${res.status})`,
          );
        }
        return res;
      },
    );

    if (response.status === 202) {
      return {
        batchId,
        ready: false,
        totalRows: 0,
        applied: 0,
        ignored: 0,
        rejected: 0,
        pending: 0,
        rows: [],
      };
    }

    if (response.status === 404) {
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        `NetCo batch "${batchId}" was not found`,
      );
    }

    if (response.status < 200 || response.status >= 300) {
      throw new DomainError(
        BillerErrorCode.BILLER_UNAVAILABLE,
        `NetCo returned HTTP ${response.status} while fetching batch results`,
      );
    }

    return this.applyResultCsv(response.body, batchId);
  }

  async applyResultCsv(
    csvText: string,
    batchId?: string,
  ): Promise<NetCoBatchResultSummary> {
    const parsed = parseNetCoResultCsv(csvText);
    const rows: NetCoBatchResultRowOutcome[] = [];
    let applied = 0;
    let ignored = 0;
    let rejected = 0;
    let pending = 0;

    for (const row of parsed) {
      if (row.status === 'PENDING') {
        pending += 1;
        rows.push({
          paymentReference: row.paymentReference,
          status: row.status,
          outcome: 'PENDING',
        });
        continue;
      }

      if (!this.paymentResultPort) {
        rows.push({
          paymentReference: row.paymentReference,
          status: row.status,
          outcome: 'UNWIRED',
        });
        continue;
      }

      const result = await this.paymentResultPort.applyBillerResult({
        reference: row.paymentReference,
        outcome: row.status,
        source: 'SETTLEMENT',
        billerReference: row.billerReference,
        reason: row.failureReason,
      });

      if (result === 'APPLIED') applied += 1;
      else if (result === 'IGNORED_DUPLICATE') ignored += 1;
      else rejected += 1;

      rows.push({
        paymentReference: row.paymentReference,
        status: row.status,
        outcome: result,
      });
    }

    return {
      batchId,
      ready: true,
      totalRows: parsed.length,
      applied,
      ignored,
      rejected,
      pending,
      rows,
    };
  }

  async queryStatus(paymentReference: string): Promise<BillerQueryResult> {
    if (this.pendingQueue.has(paymentReference)) {
      return {
        status: 'PENDING',
        billerReference: `NETCO-QUEUED-${paymentReference}`,
      };
    }

    try {
      const response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}/batch/payments/${encodeURIComponent(paymentReference)}`,
            method: 'GET',
            headers: { Accept: 'application/json' },
            timeoutMs,
          });
          if (res.status >= 500) {
            throw new BillerTransientError(
              this.billerCode,
              `NetCo status query upstream error (${res.status})`,
            );
          }
          return res;
        },
      );

      if (response.status === 404) {
        return { status: 'UNKNOWN' };
      }

      const payload = this.safeParseJson<NetCoPaymentStatusDto>(response.body);
      const status = payload?.status?.toUpperCase();
      if (status === 'COMPLETED') {
        return {
          status: 'COMPLETED',
          billerReference: payload?.billerReference,
        };
      }
      if (status === 'FAILED') {
        return {
          status: 'FAILED',
          failureReason:
            payload?.failureReason ?? 'NetCo batch payment failed',
        };
      }
      if (status === 'PENDING' || status === 'PROCESSING') {
        return { status: 'PENDING' };
      }
      return { status: 'UNKNOWN' };
    } catch {
      return { status: 'UNKNOWN' };
    }
  }

  private safeParseJson<T>(raw: string): T | null {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
}
