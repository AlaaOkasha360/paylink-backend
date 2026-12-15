import type { Money } from '../../../../lib/utils/money';
import type { FraudCheckRequest } from '../../interface/fraud-checks.port';
import { BaseFraudRule } from './fraud-rule';

export class AmountRule extends BaseFraudRule {
  constructor(
    private readonly minimum: Money,
    private readonly maximum: Money,
  ) {
    super();
  }

  protected check({ billAmount }: FraudCheckRequest) {
    if (billAmount.lessThan(this.minimum)) return 'SINGLE_PAYMENT_BELOW_MINIMUM';
    if (billAmount.greaterThan(this.maximum)) return 'SINGLE_PAYMENT_ABOVE_MAXIMUM';
    return null;
  }
}
