import type { Money } from '../../../../lib/utils/money';
import { AmountRule } from './amount.rule';
import { BlockedAccountRule } from './blocked-account.rule';
import { DailyLimitRule } from './daily-limit.rule';
import type { FraudRule } from './fraud-rule';
import { VelocityRule } from './velocity.rule';

export interface FraudLimits {
  minSinglePayment: Money;
  maxSinglePayment: Money;
  basicDailyLimit: Money;
  verifiedDailyLimit: Money;
  velocityMaxPayments: number;
}

/** The order here is the order in which the rules run. */
export function buildFraudChain(limits: FraudLimits): FraudRule {
  const first = new BlockedAccountRule();
  first
    .setNext(new AmountRule(limits.minSinglePayment, limits.maxSinglePayment))
    .setNext(new DailyLimitRule(limits.basicDailyLimit, limits.verifiedDailyLimit))
    .setNext(new VelocityRule(limits.velocityMaxPayments));
  return first;
}
