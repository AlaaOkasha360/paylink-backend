import type { Money } from '../../../../lib/utils/money';
import type { FraudCheckRequest } from '../../interface/fraud-checks.port';
import { BaseFraudRule } from './fraud-rule';

export class DailyLimitRule extends BaseFraudRule {
  constructor(
    private readonly basicLimit: Money,
    private readonly verifiedLimit: Money,
  ) {
    super();
  }

  protected check({ account, totalAmount, activity }: FraudCheckRequest) {
    const limit = account.verificationLevel === 'VERIFIED' ? this.verifiedLimit : this.basicLimit;
    return activity.spentToday.add(totalAmount).greaterThan(limit) ? 'DAILY_LIMIT_EXCEEDED' : null;
  }
}
