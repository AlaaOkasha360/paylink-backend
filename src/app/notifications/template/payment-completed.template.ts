import { PaymentCompletedEvent } from '../../../lib/event/domain-events';

export function paymentCompletedTemplate(
  event: PaymentCompletedEvent,
  locale: 'en' | 'ar',
): string {
  if (locale === 'ar') {
    return `تم إتمام عملية الدفع بنجاح.
المبلغ: ${event.totalAmount}
رقم العملية: ${event.paymentReference}`;
  }

  return `Your payment has been completed successfully.
Amount: ${event.totalAmount}
Reference: ${event.paymentReference}`;
}
