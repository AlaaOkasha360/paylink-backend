import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PayLinkConfig } from '../../../lib/config/app.config';
import { DomainError } from '../../../lib/error/domain.error';
import { Money } from '../../../lib/utils/money';
import { HttpTimeoutError } from '../../../pkg/http-client/http-client.port';
import type { HttpClientPort } from '../../../pkg/http-client/http-client.port';
import {
  BillInquiryInput,
  BillInquiryResult,
  BillerPaymentResult,
} from '../interface/biller-adapter.port';

/**
 * Initial procedural biller dispatch ("code before" Adapter + Factory refactoring).
 * Intentionally mixes ElectroCo JSON, AquaCo SOAP/XML, and TopUpNet async REST
 * inside conditional branches to illustrate the OCP and coupling problem solved
 * by the Adapter + Factory patterns.
 */
@Injectable()
export class BillerClientService {
  constructor(
    private readonly httpClient: HttpClientPort,
    private readonly configService: ConfigService,
  ) {}

  async inquire(input: BillInquiryInput): Promise<BillInquiryResult> {
    const billers = this.configService.get<PayLinkConfig['billers']>('billers');
    const timeoutMs = (billers?.timeoutSeconds ?? 10) * 1000;

    if (input.billerCode === 'electroco') {
      const baseUrl = billers?.electrocoUrl ?? 'http://electroco:4001';
      const res = await this.httpClient.request({
        url: `${baseUrl}/v1/bills/${encodeURIComponent(input.billIdentifier)}`,
        method: 'GET',
        timeoutMs,
      });
      if (res.status >= 400) {
        throw new DomainError('BILLER_INQUIRY_FAILED', 'ElectroCo inquiry failed');
      }
      const data = JSON.parse(res.body) as {
        meterNumber: string;
        amount: string;
        customerName?: string;
      };
      return {
        billIdentifier: data.meterNumber,
        billAmount: Money.fromDecimalString(data.amount),
        customerName: data.customerName,
      };
    }

    if (input.billerCode === 'aquaco') {
      const baseUrl = billers?.aquacoUrl ?? 'http://aquaco:4002';
      const xml = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><InquireWaterBillRequest><SubscriberNumber>${input.billIdentifier}</SubscriberNumber></InquireWaterBillRequest></soap:Body></soap:Envelope>`;
      const res = await this.httpClient.request({
        url: `${baseUrl}/soap/water`,
        method: 'POST',
        headers: { 'Content-Type': 'application/xml' },
        body: xml,
        timeoutMs,
      });
      const amountMatch = /<AmountDue>([^<]+)<\/AmountDue>/i.exec(res.body);
      if (res.status >= 400 || !amountMatch) {
        throw new DomainError('BILLER_INQUIRY_FAILED', 'AquaCo inquiry failed');
      }
      return {
        billIdentifier: input.billIdentifier,
        billAmount: Money.fromDecimalString(amountMatch[1].trim()),
      };
    }

    if (input.billerCode === 'topupnet') {
      const baseUrl = billers?.topupnetUrl ?? 'http://topupnet:4003';
      const res = await this.httpClient.request({
        url: `${baseUrl}/api/inquiry/${encodeURIComponent(input.billIdentifier)}`,
        method: 'GET',
        timeoutMs,
      });
      if (res.status >= 400) {
        throw new DomainError('BILLER_INQUIRY_FAILED', 'TopUpNet inquiry failed');
      }
      const data = JSON.parse(res.body) as { phoneNumber: string; amount: string };
      return {
        billIdentifier: data.phoneNumber,
        billAmount: Money.fromDecimalString(data.amount),
      };
    }

    throw new DomainError('UNKNOWN_BILLER', `Unsupported biller: ${input.billerCode}`);
  }

  async pay(
    paymentReference: string,
    input: BillInquiryInput,
    billAmount: Money,
  ): Promise<BillerPaymentResult> {
    const billers = this.configService.get<PayLinkConfig['billers']>('billers');
    const timeoutMs = (billers?.timeoutSeconds ?? 10) * 1000;

    try {
      if (input.billerCode === 'electroco') {
        const baseUrl = billers?.electrocoUrl ?? 'http://electroco:4001';
        const res = await this.httpClient.request({
          url: `${baseUrl}/v1/payments`,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reference: paymentReference,
            meterNumber: input.billIdentifier,
            amount: billAmount.toDecimalString(),
          }),
          timeoutMs,
        });
        const data = JSON.parse(res.body) as {
          status: string;
          billerReference?: string;
          message?: string;
        };
        return res.status < 400 && data.status === 'PAID'
          ? { status: 'COMPLETED', billerReference: data.billerReference }
          : { status: 'FAILED', failureReason: data.message ?? 'Payment rejected' };
      }

      if (input.billerCode === 'aquaco') {
        const baseUrl = billers?.aquacoUrl ?? 'http://aquaco:4002';
        const xml = `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><PayWaterBillRequest><TransactionRef>${paymentReference}</TransactionRef><SubscriberNumber>${input.billIdentifier}</SubscriberNumber><PaymentAmount>${billAmount.toDecimalString()}</PaymentAmount></PayWaterBillRequest></soap:Body></soap:Envelope>`;
        const res = await this.httpClient.request({
          url: `${baseUrl}/soap/water`,
          method: 'POST',
          headers: { 'Content-Type': 'application/xml' },
          body: xml,
          timeoutMs,
        });
        if (res.status >= 400 || res.body.includes('<soap:Fault>')) {
          return { status: 'FAILED', failureReason: 'AquaCo rejected payment' };
        }
        const receiptMatch = /<ReceiptNumber>([^<]+)<\/ReceiptNumber>/i.exec(res.body);
        return { status: 'COMPLETED', billerReference: receiptMatch?.[1].trim() };
      }

      if (input.billerCode === 'topupnet') {
        const baseUrl = billers?.topupnetUrl ?? 'http://topupnet:4003';
        const res = await this.httpClient.request({
          url: `${baseUrl}/api/topup`,
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reference: paymentReference,
            phoneNumber: input.billIdentifier,
            amount: billAmount.toDecimalString(),
          }),
          timeoutMs,
        });
        const data = JSON.parse(res.body) as { transactionId?: string; message?: string };
        return res.status < 400
          ? { status: 'ACCEPTED', billerReference: data.transactionId }
          : { status: 'FAILED', failureReason: data.message ?? 'TopUpNet rejected' };
      }
    } catch (error) {
      if (error instanceof HttpTimeoutError) {
        return { status: 'TIMEOUT', failureReason: 'Biller request timed out' };
      }
      throw error;
    }

    throw new DomainError('UNKNOWN_BILLER', `Unsupported biller: ${input.billerCode}`);
  }
}
