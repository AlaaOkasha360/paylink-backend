import { PaymentEventType, PaymentStatus } from '../../enum/payment-status.enum';
import { paymentStateFor } from './payment-state.factory';

export { IllegalTransitionError } from './illegal-transition.error';

/** Validates a transition and returns the new status. */
export function nextStatus(
  from: PaymentStatus,
  event: PaymentEventType,
): PaymentStatus {
  return paymentStateFor(from)[event]();
}
