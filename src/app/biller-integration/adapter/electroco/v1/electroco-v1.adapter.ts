import { DomainError } from '../../../../../lib/error/domain.error';
import { Money } from '../../../../../lib/utils/money';
import { HttpTimeoutError } from '../../../../../pkg/http-client/http-client.port';
import type { HttpClientPort } from '../../../../../pkg/http-client/http-client.port';
import { BillerErrorCode } from '../../../enum/biller-error-code.enum';
import type {
  BillerAdapter,
  BillerPaymentResult,
  BillerQueryResult,
  BillInquiryInput,
  BillInquiryResult,
} from '../../../interface/biller-adapter.port';
import {
  BillerResilienceService,
  BillerTransientError,
} from '../../../service/resilience.service';

interface ElectroCoV1InquiryDto {
  meterNumber: string;
  amount: string;
  customerName?: string;
}

interface ElectroCoV1PaymentDto {
  status?: string;
  billerReference?: string;
  errorCode?: string;
  message?: string;
}

const ELECTROCO_ERROR_MESSAGES: Record<string, string> = {
  METER_NOT_FOUND: 'Electricity meter number was not found',
  METER_DISCONNECTED: 'Electricity meter is disconnected',
  INVALID_PAYLOAD: 'Invalid payment payload sent to electricity provider',
  MISSING_FIELDS: 'Required electricity bill fields are missing',
};

function translateElectroCoError(errorCode?: string, fallback?: string): string {
  if (errorCode && ELECTROCO_ERROR_MESSAGES[errorCode]) {
    return ELECTROCO_ERROR_MESSAGES[errorCode];
  }
  return fallback ?? 'Electricity provider rejected the payment';
}

/**
 * ElectroCo API v1 Adapter (REST JSON, amounts in EGP decimal strings).
 * All ElectroCo v1 DTOs, paths, and error codes stay isolated inside this folder.
 */
export class ElectroCoV1Adapter implements BillerAdapter {
  public readonly billerCode = 'electroco';

  constructor(
    private readonly baseUrl: string,
    private readonly httpClient: HttpClientPort,
    private readonly resilience: BillerResilienceService,
  ) {}

  async inquire(input: BillInquiryInput): Promise<BillInquiryResult> {
    const response = await this.resilience.execute(
      this.billerCode,
      async (timeoutMs) => {
        const res = await this.httpClient.request({
          url: `${this.baseUrl}/v1/bills/${encodeURIComponent(input.billIdentifier)}`,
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
        `Electricity meter "${input.billIdentifier}" was not found`,
      );
    }

    if (response.status >= 400) {
      const errBody = this.safeParseJson<ElectroCoV1PaymentDto>(response.body);
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        translateElectroCoError(errBody?.errorCode, errBody?.message),
      );
    }

    const payload = this.safeParseJson<ElectroCoV1InquiryDto>(response.body);
    if (!payload?.amount) {
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        'Electricity provider returned an invalid inquiry response',
      );
    }

    return {
      billIdentifier: payload.meterNumber ?? input.billIdentifier,
      billAmount: Money.fromDecimalString(payload.amount),
      customerName: payload.customerName,
    };
  }

  async pay(
    paymentReference: string,
    input: BillInquiryInput,
    billAmount: Money,
  ): Promise<BillerPaymentResult> {
    try {
      const response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}/v1/payments`,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              reference: paymentReference,
              meterNumber: input.billIdentifier,
              amount: billAmount.toDecimalString(),
            }),
            timeoutMs,
          });
          if (res.status >= 500) {
            throw new BillerTransientError(
              this.billerCode,
              `Upstream payment error (${res.status})`,
            );
          }
          return res;
        },
      );

      const payload = this.safeParseJson<ElectroCoV1PaymentDto>(response.body);

      if (response.status >= 200 && response.status < 300 && payload?.status === 'PAID') {
        return {
          status: 'COMPLETED',
          billerReference: payload.billerReference,
        };
      }

      return {
        status: 'FAILED',
        failureReason: translateElectroCoError(
          payload?.errorCode,
          payload?.message,
        ),
      };
    } catch (error) {
      if (error instanceof HttpTimeoutError) {
        return {
          status: 'TIMEOUT',
          failureReason: 'Electricity provider did not respond within timeout',
        };
      }
      if (
        error instanceof DomainError &&
        (error.code === BillerErrorCode.CIRCUIT_OPEN ||
          error.code === BillerErrorCode.CONCURRENCY_LIMIT_EXCEEDED)
      ) {
        // Request was never dispatched to the biller; safe to fail fast.
        return {
          status: 'FAILED',
          failureReason: error.message,
        };
      }
      // Network/5xx error after dispatch leaves biller outcome uncertain.
      return {
        status: 'TIMEOUT',
        failureReason:
          error instanceof Error ? error.message : 'Electricity provider error',
      };
    }
  }

  async queryStatus(paymentReference: string): Promise<BillerQueryResult> {
    try {
      const response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}/v1/payments/${encodeURIComponent(paymentReference)}`,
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
        return { status: 'UNKNOWN', failureReason: 'Payment not found at biller' };
      }

      const payload = this.safeParseJson<ElectroCoV1PaymentDto>(response.body);
      if (payload?.status === 'PAID') {
        return {
          status: 'COMPLETED',
          billerReference: payload.billerReference,
        };
      }
      if (payload?.status === 'FAILED') {
        return {
          status: 'FAILED',
          failureReason: translateElectroCoError(
            payload.errorCode,
            payload.message,
          ),
        };
      }
      if (payload?.status === 'PENDING') {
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
