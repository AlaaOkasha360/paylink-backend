import type { Money } from '../../../lib/utils/money';

export interface PayLinkPaymentSnapshot {
  paymentReference: string;
  billAmount: Money;
  status: string;
}

export interface ReconciliationPaymentLookupPort {
  findPaymentsForBillerDate(
    billerId: string,
    settlementDate: string,
  ): Promise<PayLinkPaymentSnapshot[]>;
}

export const RECONCILIATION_PAYMENT_LOOKUP_PORT = Symbol(
  'RECONCILIATION_PAYMENT_LOOKUP_PORT',
);
