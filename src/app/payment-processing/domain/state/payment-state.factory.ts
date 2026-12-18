import { PaymentStatus } from '../../enum/payment-status.enum';
import {
  CompletedState,
  FailedState,
  FundsHeldState,
  InitiatedState,
  PaymentState,
  RefundedState,
  RejectedState,
  SentToBillerState,
  UnknownState,
} from './payment-state';

/** States hold no data, so one instance of each is enough. */
const STATES: Record<PaymentStatus, PaymentState> = {
  [PaymentStatus.INITIATED]: new InitiatedState(),
  [PaymentStatus.FUNDS_HELD]: new FundsHeldState(),
  [PaymentStatus.SENT_TO_BILLER]: new SentToBillerState(),
  [PaymentStatus.COMPLETED]: new CompletedState(),
  [PaymentStatus.FAILED]: new FailedState(),
  [PaymentStatus.UNKNOWN]: new UnknownState(),
  [PaymentStatus.REJECTED]: new RejectedState(),
  [PaymentStatus.REFUNDED]: new RefundedState(),
};

export function paymentStateFor(status: PaymentStatus): PaymentState {
  return STATES[status];
}
