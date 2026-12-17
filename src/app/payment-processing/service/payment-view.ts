import type { PaymentView } from '../interface/payment-request';
import type { Payment } from '../model/payment.entity';

export function toPaymentView(payment: Payment): PaymentView {
  return {
    paymentReference: payment.paymentReference,
    status: payment.status,
    billerCode: payment.billerCode,
    billIdentifier: payment.billIdentifier,
    billAmount: payment.billAmount.toDecimalString(),
    serviceFee: payment.serviceFee.toDecimalString(),
    totalAmount: payment.totalAmount.toDecimalString(),
    failureReason: payment.failureReason,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
  };
}
