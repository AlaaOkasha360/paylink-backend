export enum PaymentStatus {
  INITIATED = 'INITIATED',
  FUNDS_HELD = 'FUNDS_HELD',
  SENT_TO_BILLER = 'SENT_TO_BILLER',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  UNKNOWN = 'UNKNOWN',
  REJECTED = 'REJECTED',
  REFUNDED = 'REFUNDED',
}

export enum PaymentEventType {
  HOLD_FUNDS = 'holdFunds',
  REJECT = 'reject',
  SEND = 'send',
  CONFIRM = 'confirm',
  REFUSE = 'refuse',
  TIMEOUT = 'timeout',
  RELEASE = 'release',
}
