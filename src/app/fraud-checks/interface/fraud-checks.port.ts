import { Money } from '../../../lib/utils/money';

export type FraudRejectionReason =
  | 'ACCOUNT_BLOCKED'
  | 'SINGLE_PAYMENT_BELOW_MINIMUM'
  | 'SINGLE_PAYMENT_ABOVE_MAXIMUM'
  | 'DAILY_LIMIT_EXCEEDED'
  | 'VELOCITY_EXCEEDED'
  /** Rejected because an earlier VELOCITY_EXCEEDED block is still running. */
  | 'VELOCITY_BLOCKED';

export interface FraudEvaluationAccount {
  accountId: string;
  verificationLevel: 'BASIC' | 'VERIFIED';
  status: 'ACTIVE' | 'BLOCKED';
}

/** What the account did recently. The caller reads it from the payments table. */
export interface FraudActivity {
  spentToday: Money;
  paymentsInWindow: number;
  velocityBlockedAt: Date | null;
}

/** The periods the caller reads the activity for. */
export interface ActivityWindow {
  dayStart: Date;
  windowStart: Date;
  blockStart: Date;
}

export interface FraudCheckRequest {
  account: FraudEvaluationAccount;
  billAmount: Money;
  totalAmount: Money;
  activity: FraudActivity;
}

export interface FraudEvaluationResult {
  allowed: boolean;
  reason?: FraudRejectionReason;
}

export interface FraudCheckPort {
  activityWindow(now: Date): ActivityWindow;
  evaluate(request: FraudCheckRequest): Promise<FraudEvaluationResult>;
}
