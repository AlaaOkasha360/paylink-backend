import type { PaymentEventType, PaymentStatus } from '../../enum/payment-status.enum';

export class IllegalTransitionError extends Error {
  constructor(from: PaymentStatus, event: PaymentEventType) {
    super(`Event "${event}" is not allowed for a payment in status ${from}`);
    this.name = 'IllegalTransitionError';
  }
}
