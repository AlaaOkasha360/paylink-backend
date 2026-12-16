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

const AQUACO_FAULT_TRANSLATIONS: Record<string, string> = {
  AQUA_ERR_OVERPAYMENT: 'Payment amount exceeds the water bill amount due',
  AQUA_ERR_ACCOUNT_SUSPENDED: 'Water subscriber account is suspended',
  AQUA_ERR_SUBSCRIBER_NOT_FOUND: 'Water subscriber number was not found',
  AQUA_ERR_INVALID_AMOUNT: 'Invalid water bill payment amount',
  AQUA_ERR_INVALID_REQUEST: 'Invalid water bill request parameters',
};

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function unescapeXml(value: string): string {
  return value
    .replaceAll('&apos;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&gt;', '>')
    .replaceAll('&lt;', '<')
    .replaceAll('&amp;', '&');
}

function extractXmlTag(xml: string, tagName: string): string | null {
  const match = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`, 'i').exec(
    xml,
  );
  return match ? unescapeXml(match[1].trim()) : null;
}

function translateAquaCoFault(xml: string): { code: string | null; reason: string } {
  const faultCode = extractXmlTag(xml, 'faultcode');
  const faultString = extractXmlTag(xml, 'faultstring');

  if (faultCode && AQUACO_FAULT_TRANSLATIONS[faultCode]) {
    return { code: faultCode, reason: AQUACO_FAULT_TRANSLATIONS[faultCode] };
  }
  return {
    code: faultCode,
    reason: faultString || 'Water provider rejected the payment',
  };
}

/**
 * AquaCo Adapter (Water bills — SOAP-style XML over HTTP).
 * Hides XML envelope construction, tag parsing, and AquaCo proprietary fault
 * codes so no other PayLink module sees XML or biller-specific error codes.
 */
@Injectable()
export class AquaCoAdapter implements BillerAdapter {
  public readonly billerCode = 'aquaco';
  private readonly baseUrl: string;

  constructor(
    configService: ConfigService,
    @Inject(HTTP_CLIENT_PORT) private readonly httpClient: HttpClientPort,
    private readonly resilience: BillerResilienceService,
  ) {
    const billers = configService.get<PayLinkConfig['billers']>('billers');
    this.baseUrl = billers?.aquacoUrl ?? 'http://aquaco:4002';
  }

  async inquire(input: BillInquiryInput): Promise<BillInquiryResult> {
    const envelope = `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <InquireWaterBillRequest>
      <SubscriberNumber>${escapeXml(input.billIdentifier)}</SubscriberNumber>
    </InquireWaterBillRequest>
  </soap:Body>
</soap:Envelope>`;

    const response = await this.resilience.execute(
      this.billerCode,
      async (timeoutMs) => {
        const res = await this.httpClient.request({
          url: `${this.baseUrl}/soap/water`,
          method: 'POST',
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            Accept: 'application/xml',
          },
          body: envelope,
          timeoutMs,
        });
        if (res.status >= 500) {
          throw new BillerTransientError(
            this.billerCode,
            `Upstream SOAP inquiry error (${res.status})`,
          );
        }
        return res;
      },
    );

    if (response.status === 404 || response.body.includes('AQUA_ERR_SUBSCRIBER_NOT_FOUND')) {
      throw new DomainError(
        BillerErrorCode.INVALID_SUBSCRIBER,
        `Water subscriber "${input.billIdentifier}" was not found`,
      );
    }

    if (response.status >= 400 || response.body.includes('<soap:Fault>')) {
      const fault = translateAquaCoFault(response.body);
      throw new DomainError(BillerErrorCode.BILLER_INQUIRY_FAILED, fault.reason);
    }

    const amountStr = extractXmlTag(response.body, 'AmountDue');
    if (!amountStr) {
      throw new DomainError(
        BillerErrorCode.BILLER_INQUIRY_FAILED,
        'Water provider returned an invalid inquiry response',
      );
    }

    const subscriber =
      extractXmlTag(response.body, 'SubscriberNumber') ?? input.billIdentifier;
    const customerName =
      extractXmlTag(response.body, 'CustomerName') ?? undefined;

    return {
      billIdentifier: subscriber,
      billAmount: Money.fromDecimalString(amountStr),
      customerName,
    };
  }

  async pay(
    paymentReference: string,
    input: BillInquiryInput,
    billAmount: Money,
  ): Promise<BillerPaymentResult> {
    const envelope = `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <PayWaterBillRequest>
      <TransactionRef>${escapeXml(paymentReference)}</TransactionRef>
      <SubscriberNumber>${escapeXml(input.billIdentifier)}</SubscriberNumber>
      <PaymentAmount>${escapeXml(billAmount.toDecimalString())}</PaymentAmount>
    </PayWaterBillRequest>
  </soap:Body>
</soap:Envelope>`;

    try {
      const response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}/soap/water`,
            method: 'POST',
            headers: {
              'Content-Type': 'application/xml; charset=utf-8',
              Accept: 'application/xml',
            },
            body: envelope,
            timeoutMs,
          });
          if (res.status >= 500) {
            throw new BillerTransientError(
              this.billerCode,
              `Upstream SOAP payment error (${res.status})`,
            );
          }
          return res;
        },
      );

      if (response.status >= 400 || response.body.includes('<soap:Fault>')) {
        const fault = translateAquaCoFault(response.body);
        return {
          status: 'FAILED',
          failureReason: fault.reason,
        };
      }

      const resultStatus = extractXmlTag(response.body, 'ResultStatus');
      const receiptNumber =
        extractXmlTag(response.body, 'ReceiptNumber') ?? undefined;

      if (resultStatus === 'CONFIRMED') {
        return {
          status: 'COMPLETED',
          billerReference: receiptNumber,
        };
      }

      return {
        status: 'FAILED',
        failureReason: 'Water provider rejected the payment',
      };
    } catch (error) {
      if (error instanceof HttpTimeoutError) {
        return {
          status: 'TIMEOUT',
          failureReason: 'Water provider did not respond within timeout',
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
          error instanceof Error ? error.message : 'Water provider error',
      };
    }
  }

  async queryStatus(paymentReference: string): Promise<BillerQueryResult> {
    const envelope = `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">
  <soap:Body>
    <QueryWaterPaymentRequest>
      <TransactionRef>${escapeXml(paymentReference)}</TransactionRef>
    </QueryWaterPaymentRequest>
  </soap:Body>
</soap:Envelope>`;

    try {
      const response = await this.resilience.execute(
        this.billerCode,
        async (timeoutMs) => {
          const res = await this.httpClient.request({
            url: `${this.baseUrl}/soap/water`,
            method: 'POST',
            headers: {
              'Content-Type': 'application/xml; charset=utf-8',
              Accept: 'application/xml',
            },
            body: envelope,
            timeoutMs,
          });
          if (res.status >= 500) {
            throw new BillerTransientError(
              this.billerCode,
              `Upstream SOAP query error (${res.status})`,
            );
          }
          return res;
        },
      );

      if (response.status >= 400 || response.body.includes('<soap:Fault>')) {
        return { status: 'UNKNOWN' };
      }

      const resultStatus = extractXmlTag(response.body, 'ResultStatus');
      const receiptNumber =
        extractXmlTag(response.body, 'ReceiptNumber') || undefined;
      const reason = extractXmlTag(response.body, 'Reason') || undefined;

      if (resultStatus === 'CONFIRMED') {
        return { status: 'COMPLETED', billerReference: receiptNumber };
      }
      if (resultStatus === 'REJECTED') {
        return {
          status: 'FAILED',
          failureReason: reason ?? 'Water provider rejected the payment',
        };
      }
      if (resultStatus === 'PENDING') {
        return { status: 'PENDING' };
      }
      return { status: 'UNKNOWN' };
    } catch {
      return { status: 'UNKNOWN' };
    }
  }
}
