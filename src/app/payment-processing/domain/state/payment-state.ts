import { PaymentEventType, PaymentStatus } from '../../enum/payment-status.enum';
import { IllegalTransitionError } from './illegal-transition.error';

/**
 * State pattern: one class per status. Every event is forbidden by default;
 * a concrete state overrides only the events that are legal for it.
 */
export abstract class PaymentState {
  abstract readonly status: PaymentStatus;

  holdFunds(): PaymentStatus {
    return this.forbid(PaymentEventType.HOLD_FUNDS);
  }
  reject(): PaymentStatus {
    return this.forbid(PaymentEventType.REJECT);
  }
  send(): PaymentStatus {
    return this.forbid(PaymentEventType.SEND);
  }
  confirm(): PaymentStatus {
    return this.forbid(PaymentEventType.CONFIRM);
  }
  refuse(): PaymentStatus {
    return this.forbid(PaymentEventType.REFUSE);
  }
  timeout(): PaymentStatus {
    return this.forbid(PaymentEventType.TIMEOUT);
  }
  release(): PaymentStatus {
    return this.forbid(PaymentEventType.RELEASE);
  }

  private forbid(event: PaymentEventType): never {
    throw new IllegalTransitionError(this.status, event);
  }
}

export class InitiatedState extends PaymentState {
  readonly status = PaymentStatus.INITIATED;
  override holdFunds() {
    return PaymentStatus.FUNDS_HELD;
  }
  override reject() {
    return PaymentStatus.REJECTED;
  }
}

export class FundsHeldState extends PaymentState {
  readonly status = PaymentStatus.FUNDS_HELD;
  override send() {
    return PaymentStatus.SENT_TO_BILLER;
  }
}

/** The biller has the request but no definitive answer is recorded yet. */
abstract class AwaitingResultState extends PaymentState {
  override confirm() {
    return PaymentStatus.COMPLETED;
  }
  override refuse() {
    return PaymentStatus.FAILED;
  }
}

export class SentToBillerState extends AwaitingResultState {
  readonly status = PaymentStatus.SENT_TO_BILLER;
  override timeout() {
    return PaymentStatus.UNKNOWN;
  }
}

export class UnknownState extends AwaitingResultState {
  readonly status = PaymentStatus.UNKNOWN;
}

export class FailedState extends PaymentState {
  readonly status = PaymentStatus.FAILED;
  override release() {
    return PaymentStatus.REFUNDED;
  }
}

export class CompletedState extends PaymentState {
  readonly status = PaymentStatus.COMPLETED;
}

export class RejectedState extends PaymentState {
  readonly status = PaymentStatus.REJECTED;
}

export class RefundedState extends PaymentState {
  readonly status = PaymentStatus.REFUNDED;
}
