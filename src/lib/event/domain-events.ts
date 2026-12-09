export type DomainEventName =
  | 'PaymentCompleted'
  | 'PaymentFailed'
  | 'PaymentUnknown'
  | 'SettlementUploaded';

export interface PaymentCompletedEvent {
  type: 'PaymentCompleted';
  paymentReference: string;
  accountId: string;
  billerCode: string;
  billAmount: string;
  serviceFee: string;
  totalAmount: string;
  occurredAt: string;
}

export interface PaymentFailedEvent {
  type: 'PaymentFailed';
  paymentReference: string;
  accountId: string;
  billerCode: string;
  totalAmount: string;
  reason: string;
  occurredAt: string;
}

export interface PaymentUnknownEvent {
  type: 'PaymentUnknown';
  paymentReference: string;
  accountId: string;
  billerCode: string;
  totalAmount: string;
  occurredAt: string;
}

export interface SettlementUploadedEvent {
  type: 'SettlementUploaded';
  billerCode: string;
  settlementDate: string;
  recordCount: number;
  occurredAt: string;
}

export type DomainEvent =
  | PaymentCompletedEvent
  | PaymentFailedEvent
  | PaymentUnknownEvent
  | SettlementUploadedEvent;
