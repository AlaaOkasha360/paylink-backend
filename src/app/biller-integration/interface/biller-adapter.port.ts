import { Money } from '../../../lib/utils/money';

export interface BillInquiryInput {
  billerCode: string;
  serviceCode: string;
  billIdentifier: string;
  fields?: Record<string, string>;
}

export interface BillInquiryResult {
  billIdentifier: string;
  billAmount: Money;
  customerName?: string;
  expiresAt?: Date;
}

export type BillerPaymentStatus = 'COMPLETED' | 'ACCEPTED' | 'FAILED' | 'TIMEOUT';

export interface BillerPaymentResult {
  status: BillerPaymentStatus;
  billerReference?: string;
  failureReason?: string;
}

export type BillerQueryStatus = 'COMPLETED' | 'FAILED' | 'PENDING' | 'UNKNOWN';

export interface BillerQueryResult {
  status: BillerQueryStatus;
  billerReference?: string;
  failureReason?: string;
}

export interface BillerAdapter {
  readonly billerCode: string;
  inquire(input: BillInquiryInput): Promise<BillInquiryResult>;
  pay(
    paymentReference: string,
    input: BillInquiryInput,
    billAmount: Money,
  ): Promise<BillerPaymentResult>;
  queryStatus(paymentReference: string): Promise<BillerQueryResult>;
}

export interface BillerAdapterFactoryPort {
  getAdapter(billerCode: string): BillerAdapter;
}
