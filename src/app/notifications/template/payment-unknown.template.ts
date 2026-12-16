import { PaymentUnknownEvent } from '../../../lib/event/domain-events';

export function paymentUnknownTemplate(
  event: PaymentUnknownEvent,
  locale: 'en' | 'ar',
): string {
  if (locale === 'ar') {
    return `عملية الدفع قيد المعالجة. أموالك محجوزة مؤقتًا حتى يتم التأكد من حالة العملية.
رقم العملية: ${event.paymentReference}`;
  }

  return `Your payment is still processing. Your money is being held until the transaction status is confirmed.
Reference: ${event.paymentReference}`;
}
