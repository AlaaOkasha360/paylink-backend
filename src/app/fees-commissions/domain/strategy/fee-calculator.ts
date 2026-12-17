import { Money } from '../../../../lib/utils/money';
import { FeeModel } from '../../enum/fee.enum';
import type { ServiceType } from '../../interface/fees-commissions.port';

export interface FeeRuleConfig {
  serviceType: ServiceType;
  feeModel: FeeModel;
  fixedAmount?: string | null;
  percentageRate?: string | null;
  minimumFee?: string | null;
  tierThreshold?: string | null;
  tierLowFee?: string | null;
  tierHighFee?: string | null;
  isPromoActive?: boolean;
  promoBillerId?: string | null;
  promoStartDate?: string | null;
  promoEndDate?: string | null;
}

export interface FeeCalculationRequest {
  billerId: string;
  amount: Money;
  date: Date;
  rule: FeeRuleConfig;
}

function toIsoDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Initial procedural if/else implementation (TDD Green / "code before" refactoring).
 */
export function calculateFeeFromRule(request: FeeCalculationRequest): Money {
  const { billerId, amount, date, rule } = request;

  if (
    rule.isPromoActive &&
    rule.promoBillerId === billerId &&
    rule.promoStartDate &&
    rule.promoEndDate
  ) {
    const day = toIsoDateOnly(date);
    if (day >= rule.promoStartDate && day <= rule.promoEndDate) {
      return Money.zero();
    }
  }

  if (rule.feeModel === FeeModel.FIXED) {
    return Money.fromDecimalString(rule.fixedAmount ?? '0.00');
  } else if (rule.feeModel === FeeModel.PERCENTAGE) {
    const computed = amount.multiplyRateHalfUp(rule.percentageRate ?? '0');
    const minimum = Money.fromDecimalString(rule.minimumFee ?? '0.00');
    return Money.max(computed, minimum);
  } else if (rule.feeModel === FeeModel.TIERED) {
    const threshold = Money.fromDecimalString(rule.tierThreshold ?? '0.00');
    if (amount.lessThanOrEqual(threshold)) {
      return Money.fromDecimalString(rule.tierLowFee ?? '0.00');
    }
    return Money.fromDecimalString(rule.tierHighFee ?? '0.00');
  } else if (rule.feeModel === FeeModel.PROMOTION) {
    return Money.zero();
  }

  throw new Error(`Unsupported fee model: ${String(rule.feeModel)}`);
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
