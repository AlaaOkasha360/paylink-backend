import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PayLinkConfig } from '../../../../lib/config/app.config';
import { DomainError } from '../../../../lib/error/domain.error';
import { Money } from '../../../../lib/utils/money';
import {
  HTTP_CLIENT_PORT,
  HttpTimeoutError,
} from '../../../../pkg/http-client/http-client.port';
import type { HttpClientPort } from '../../../../pkg/http-client/http-client.port';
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

interface TopUpNetInquiryDto {
  phoneNumber: string;
  amount: string;
  operator?: string;
}

interface TopUpNetPaymentDto {
  status?: string;
  transactionId?: string;
  errorCode?: string;
  message?: string;
  reason?: string;
}

/**
 * TopUpNet Adapter (Mobile top-up — REST JSON, asynchronous with callback).
 * Replies ACCEPTED on initial submit; final outcome arrives asynchronously via
 * POST /callbacks/topupnet or is retrieved via queryStatus during Unknown retry.
 */
@Injectable()
export class TopUpNetAdapter implements BillerAdapter {
  public readonly billerCode = 'topupnet';
  private readonly baseUrl: string;
  private readonly callbackUrl: string;

  constructor(
    configService: ConfigService,
    @Inject(HTTP_CLIENT_PORT) private readonly httpClient: HttpClientPort,
    private readonly resilience: BillerResilienceService,
  ) {
    const billers = configService.get<PayLinkConfig['billers']>('billers');
    const appPort = configService.get<PayLinkConfig['app']>('app')?.port ?? 3000;
    this.baseUrl = billers?.topupnetUrl ?? 'http://topupnet:4003';
    this.callbackUrl =
      process.env.TOPUPNET_CALLBACK_URL ??
      `http://app:${appPort}/callbacks/topupnet`;
  }

  async inquire(input: BillInquiryInput): Promise<BillInquiryResult> {
    const response = await this.resilience.execute(
      this.billerCode,
      async (timeoutMs) => {
        const res = await this.httpClient.request({
          url: `${this.baseUrl}/api/inquiry/${encodeURIComponent(input.billIdentifier)}`,
          method: 'GET',
          headers: { Accept: 'application/json' },
          timeoutMs,
        });
        if (res.status >= 500) {
          throw new BillerTransientError(
            this.billerCode,
            `Upstream inquiry error (${res.status})`,
          );
        }
        return res;
      },
    );

    if (response.status === 404) {
      throw new DomainError(
        BillerErrorCode.INVALID_SUBSCRIBER,
        `Mobile number "${input.billIdentifier}" was not found`,
      );
    }

    if (response.status >= 400) {
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        'Mobile operator inquiry failed',
      );
    }

    const payload = this.safeParseJson<TopUpNetInquiryDto>(response.body);
    if (!payload?.amount) {
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        'Mobile operator returned an invalid inquiry response',
      );
    }

    return {
      billIdentifier: payload.phoneNumber ?? input.billIdentifier,
      billAmount: Money.fromDecimalString(payload.amount),
      customerName: payload.operator,
    };
  }

  async pay(
    paymentReference: string,
    input: BillInquiryInput,
    billAmount: Money,
  ): Promise<BillerPaymentResult> {
    const callbackUrl = input.fields?.callbackUrl ?? this.callbackUrl;

    try {
      const response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}/api/topup`,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              reference: paymentReference,
              phoneNumber: input.billIdentifier,
              amount: billAmount.toDecimalString(),
              callbackUrl,
            }),
            timeoutMs,
          });
          if (res.status >= 500) {
            throw new BillerTransientError(
              this.billerCode,
              `Upstream top-up error (${res.status})`,
            );
          }
          return res;
        },
      );

      const payload = this.safeParseJson<TopUpNetPaymentDto>(response.body);

      if (
        response.status >= 200 &&
        response.status < 300 &&
        payload?.status === 'accepted'
      ) {
        return {
          status: 'ACCEPTED',
          billerReference: payload.transactionId,
        };
      }

      if (
        response.status >= 200 &&
        response.status < 300 &&
        payload?.status === 'success'
      ) {
        return {
          status: 'COMPLETED',
          billerReference: payload.transactionId,
        };
      }

      return {
        status: 'FAILED',
        failureReason:
          payload?.message ?? 'Mobile operator rejected the top-up request',
      };
    } catch (error) {
      if (error instanceof HttpTimeoutError) {
        return {
          status: 'TIMEOUT',
          failureReason: 'Mobile operator did not respond within timeout',
        };
      }
      if (
        error instanceof DomainError &&
        (error.code === BillerErrorCode.CIRCUIT_OPEN ||
          error.code === BillerErrorCode.CONCURRENCY_LIMIT_EXCEEDED)
      ) {
        return {
          status: 'FAILED',
          failureReason: error.message,
        };
      }
      return {
        status: 'TIMEOUT',
        failureReason:
          error instanceof Error ? error.message : 'Mobile operator error',
      };
    }
  }

  async queryStatus(paymentReference: string): Promise<BillerQueryResult> {
    try {
      const response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}/api/topup/${encodeURIComponent(paymentReference)}`,
            method: 'GET',
            headers: { Accept: 'application/json' },
            timeoutMs,
          });
          if (res.status >= 500) {
            throw new BillerTransientError(
              this.billerCode,
              `Upstream status error (${res.status})`,
            );
          }
          return res;
        },
      );

      if (response.status === 404) {
        return { status: 'UNKNOWN' };
      }

      const payload = this.safeParseJson<TopUpNetPaymentDto>(response.body);
      if (payload?.status === 'success') {
        return { status: 'COMPLETED', billerReference: payload.transactionId };
      }
      if (payload?.status === 'failed') {
        return {
          status: 'FAILED',
          failureReason: payload.reason ?? 'Mobile operator failed top-up',
        };
      }
      if (payload?.status === 'accepted' || payload?.status === 'pending') {
        return { status: 'PENDING', billerReference: payload.transactionId };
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
