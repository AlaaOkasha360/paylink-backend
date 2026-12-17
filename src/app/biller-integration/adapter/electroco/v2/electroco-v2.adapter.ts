import { createHmac } from 'node:crypto';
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

interface ElectroCoV2InvoiceDto {
  meter_id: string;
  amount_piasters: number;
  subscriber_name?: string;
  invoice_ref?: string;
}

interface ElectroCoV2SettlementDto {
  settlement_state?: string;
  provider_tx_id?: string;
  decline_code?: string;
  decline_message?: string;
}

const ELECTROCO_V2_DECLINE_MESSAGES: Record<string, string> = {
  METER_NOT_FOUND: 'Electricity meter number was not found',
  METER_DISCONNECTED: 'Electricity meter is disconnected',
  INVALID_SIGNATURE: 'Electricity provider rejected request signature',
  INVALID_AMOUNT_PIASTERS: 'Invalid electricity bill amount in piasters',
  MISSING_FIELDS: 'Required electricity bill fields are missing',
};

function translateV2Decline(declineCode?: string, fallback?: string): string {
  if (declineCode && ELECTROCO_V2_DECLINE_MESSAGES[declineCode]) {
    return ELECTROCO_V2_DECLINE_MESSAGES[declineCode];
  }
  return fallback ?? 'Electricity provider rejected the payment';
}

export function signElectroCoV2Request(
  secret: string,
  method: string,
  path: string,
  timestamp: string,
  body: string,
): string {
  const canonical = `${method.toUpperCase()}\n${path}\n${timestamp}\n${body}`;
  return createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
}

/**
 * ElectroCo API v2 Adapter (Change Request — Brief Section 2.4):
 *  - New field names (meter_id, client_tx_id, amount_piasters, settlement_state, provider_tx_id)
 *  - Amounts strictly in integer piasters via Money.toPiasters() / Money.fromPiasters() (zero floats)
 *  - HMAC-SHA256 signature on every request (X-ElectroCo-Timestamp + X-ElectroCo-Signature)
 *
 * Strictly isolated inside src/app/biller-integration/adapter/electroco/.
 */
export class ElectroCoV2Adapter implements BillerAdapter {
  public readonly billerCode = 'electroco';

  constructor(
    private readonly baseUrl: string,
    private readonly signingSecret: string,
    private readonly httpClient: HttpClientPort,
    private readonly resilience: BillerResilienceService,
    private readonly nowProvider: () => Date = () => new Date(),
  ) {}

  async inquire(input: BillInquiryInput): Promise<BillInquiryResult> {
    const path = `/v2/accounts/${encodeURIComponent(input.billIdentifier)}/invoice`;
    const response = await this.resilience.execute(
      this.billerCode,
      async (timeoutMs) => {
        const res = await this.httpClient.request({
          url: `${this.baseUrl}${path}`,
          method: 'GET',
          headers: this.buildSignedHeaders('GET', path, ''),
          timeoutMs,
        });
        if (res.status >= 500) {
          throw new BillerTransientError(
            this.billerCode,
            `Upstream v2 inquiry error (${res.status})`,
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
      const errBody = this.safeParseJson<ElectroCoV2SettlementDto>(
        response.body,
      );
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        translateV2Decline(errBody?.decline_code, errBody?.decline_message),
      );
    }

    const payload = this.safeParseJson<ElectroCoV2InvoiceDto>(response.body);
    if (
      !payload ||
      typeof payload.amount_piasters !== 'number' ||
      !Number.isInteger(payload.amount_piasters)
    ) {
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        'Electricity provider returned an invalid v2 invoice response',
      );
    }

    return {
      billIdentifier: payload.meter_id ?? input.billIdentifier,
      billAmount: Money.fromPiasters(payload.amount_piasters),
      customerName: payload.subscriber_name,
    };
  }

  async pay(
    paymentReference: string,
    input: BillInquiryInput,
    billAmount: Money,
  ): Promise<BillerPaymentResult> {
    const path = '/v2/settlements';
    const body = JSON.stringify({
      client_tx_id: paymentReference,
      meter_id: input.billIdentifier,
      amount_piasters: Number(billAmount.toPiasters()),
    });

    try {
      const response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}${path}`,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...this.buildSignedHeaders('POST', path, body),
            },
            body,
            timeoutMs,
          });
          if (res.status >= 500) {
            throw new BillerTransientError(
              this.billerCode,
              `Upstream v2 payment error (${res.status})`,
            );
          }
          return res;
        },
      );

      const payload = this.safeParseJson<ElectroCoV2SettlementDto>(
        response.body,
      );

      if (
        response.status >= 200 &&
        response.status < 300 &&
        payload?.settlement_state === 'SETTLED'
      ) {
        return {
          status: 'COMPLETED',
          billerReference: payload.provider_tx_id,
        };
      }

      return {
        status: 'FAILED',
        failureReason: translateV2Decline(
          payload?.decline_code,
          payload?.decline_message,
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
        return {
          status: 'FAILED',
          failureReason: error.message,
        };
      }
      return {
        status: 'TIMEOUT',
        failureReason:
          error instanceof Error ? error.message : 'Electricity provider error',
      };
    }
  }

  async queryStatus(paymentReference: string): Promise<BillerQueryResult> {
    const path = `/v2/settlements/${encodeURIComponent(paymentReference)}`;
    try {
      const response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}${path}`,
            method: 'GET',
            headers: this.buildSignedHeaders('GET', path, ''),
            timeoutMs,
          });
          if (res.status >= 500) {
            throw new BillerTransientError(
              this.billerCode,
              `Upstream v2 status error (${res.status})`,
            );
          }
          return res;
        },
      );

      if (response.status === 404) {
        return { status: 'UNKNOWN', failureReason: 'Payment not found at biller' };
      }

      const payload = this.safeParseJson<ElectroCoV2SettlementDto>(
        response.body,
      );
      if (payload?.settlement_state === 'SETTLED') {
        return {
          status: 'COMPLETED',
          billerReference: payload.provider_tx_id,
        };
      }
      if (payload?.settlement_state === 'DECLINED') {
        return {
          status: 'FAILED',
          failureReason: translateV2Decline(
            payload.decline_code,
            payload.decline_message,
          ),
        };
      }
      if (payload?.settlement_state === 'PENDING') {
        return { status: 'PENDING' };
      }
      return { status: 'UNKNOWN' };
    } catch {
      return { status: 'UNKNOWN' };
    }
  }

  private buildSignedHeaders(
    method: string,
    path: string,
    body: string,
  ): Record<string, string> {
    const timestamp = this.nowProvider().toISOString();
    const signature = signElectroCoV2Request(
      this.signingSecret,
      method,
      path,
      timestamp,
      body,
    );
    return {
      Accept: 'application/json',
      'X-ElectroCo-Timestamp': timestamp,
      'X-ElectroCo-Signature': signature,
    };
  }

  private safeParseJson<T>(raw: string): T | null {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }
}
