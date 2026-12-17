import { Money } from '../../../../lib/utils/money';
import type {
  FeeCalculationRequest,
  FeeRuleConfig,
} from './fee-strategy.interface';
import { FeeStrategyResolver } from './fee-strategy.resolver';

export type { FeeCalculationRequest, FeeRuleConfig };

const defaultResolver = new FeeStrategyResolver();

export function calculateFeeFromRule(
  request: FeeCalculationRequest,
  resolver: FeeStrategyResolver = defaultResolver,
): Money {
  return resolver.calculate(request);
}

export function calculateAgentCommission(
  fee: Money,
  commissionRate: string,
): Money {
  if (!fee.isPositive()) {
    return Money.zero();
  }
  return fee.multiplyRateHalfUp(commissionRate);
}
