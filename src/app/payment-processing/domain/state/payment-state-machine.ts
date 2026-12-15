import { PaymentEventType, PaymentStatus } from '../../enum/payment-status.enum';

export class IllegalTransitionError extends Error {
  constructor(from: PaymentStatus, event: PaymentEventType) {
    super(`Event "${event}" is not allowed for a payment in status ${from}`);
    this.name = 'IllegalTransitionError';
  }
}

export function nextStatus(
  from: PaymentStatus,
  event: PaymentEventType,
): PaymentStatus {
  if (from === PaymentStatus.INITIATED) {
    if (event === PaymentEventType.HOLD_FUNDS) return PaymentStatus.FUNDS_HELD;
    if (event === PaymentEventType.REJECT) return PaymentStatus.REJECTED;
  } else if (from === PaymentStatus.FUNDS_HELD) {
    if (event === PaymentEventType.SEND) return PaymentStatus.SENT_TO_BILLER;
  } else if (from === PaymentStatus.SENT_TO_BILLER) {
    if (event === PaymentEventType.CONFIRM) return PaymentStatus.COMPLETED;
    if (event === PaymentEventType.REFUSE) return PaymentStatus.FAILED;
    if (event === PaymentEventType.TIMEOUT) return PaymentStatus.UNKNOWN;
  } else if (from === PaymentStatus.UNKNOWN) {
    if (event === PaymentEventType.CONFIRM) return PaymentStatus.COMPLETED;
    if (event === PaymentEventType.REFUSE) return PaymentStatus.FAILED;
  } else if (from === PaymentStatus.FAILED) {
    if (event === PaymentEventType.RELEASE) return PaymentStatus.REFUNDED;
  }
  throw new IllegalTransitionError(from, event);
}
