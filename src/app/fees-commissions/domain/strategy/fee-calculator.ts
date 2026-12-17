import type { Money } from '../../../../lib/utils/money';
import type { FeeModel } from '../../enum/fee.enum';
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

export function calculateFeeFromRule(_request: FeeCalculationRequest): Money {
  throw new Error('Not implemented yet (TDD Red phase)');
}

export function calculateAgentCommission(
  _fee: Money,
  _commissionRate: string,
): Money {
  throw new Error('Not implemented yet (TDD Red phase)');
}
