import { PaymentFailedEvent } from '../../../lib/event/domain-events';

export function paymentFailedTemplate(
  event: PaymentFailedEvent,
  locale: 'en' | 'ar',
): string {
  if (locale === 'ar') {
    return `فشلت عملية الدفع.
السبب: ${event.reason}
رقم العملية: ${event.paymentReference}`;
  }

  return `Your payment has failed.
Reason: ${event.reason}
Reference: ${event.paymentReference}`;
}
