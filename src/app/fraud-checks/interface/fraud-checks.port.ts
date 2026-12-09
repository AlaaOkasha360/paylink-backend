import { Money } from '../../../lib/utils/money';

export type FraudRejectionReason =
  | 'ACCOUNT_BLOCKED'
  | 'SINGLE_PAYMENT_BELOW_MINIMUM'
  | 'SINGLE_PAYMENT_ABOVE_MAXIMUM'
  | 'DAILY_LIMIT_EXCEEDED'
  | 'VELOCITY_EXCEEDED';

export interface FraudEvaluationAccount {
  accountId: string;
  verificationLevel: 'BASIC' | 'VERIFIED';
  status: 'ACTIVE' | 'BLOCKED';
  dailyLimit: Money;
}

export interface FraudEvaluationResult {
  allowed: boolean;
  reason?: FraudRejectionReason;
}

export interface FraudCheckPort {
  evaluate(
    account: FraudEvaluationAccount,
    amount: Money,
  ): Promise<FraudEvaluationResult>;
}
