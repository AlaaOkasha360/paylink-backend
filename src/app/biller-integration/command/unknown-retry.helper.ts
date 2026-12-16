import type { BillerAdapterFactoryPort } from '../interface/biller-adapter.port';
import type { PaymentResultPort } from '../../payment-processing/interface/payment-result.port';

/**
 * Initial procedural retry helper ("code before" Command pattern refactoring).
 * Directly couples retry scheduling to setTimeout timers without command
 * encapsulation, queue inspection, or deterministic FakeClock testability.
 */
export function scheduleUnknownPaymentRetriesProcedural(
  paymentReference: string,
  billerCode: string,
  adapterFactory: BillerAdapterFactoryPort,
  paymentResultPort: PaymentResultPort,
): void {
  const delaysMinutes = [1, 5, 15];
  let resolved = false;

  for (const minutes of delaysMinutes) {
    const timer = setTimeout(() => {
      if (resolved) {
        return;
      }
      const adapter = adapterFactory.getAdapter(billerCode);
      void adapter.queryStatus(paymentReference).then((queryRes) => {
        if (queryRes.status === 'COMPLETED' || queryRes.status === 'FAILED') {
          resolved = true;
          return paymentResultPort.applyBillerResult({
            reference: paymentReference,
            outcome: queryRes.status,
            source: 'RETRY',
            billerReference: queryRes.billerReference,
            reason: queryRes.failureReason,
          });
        }
        return undefined;
      });
    }, minutes * 60_000);
    timer.unref?.();
  }
}
