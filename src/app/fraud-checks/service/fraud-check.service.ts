import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PayLinkConfig } from '../../../lib/config/app.config';
import { Money } from '../../../lib/utils/money';
import { activityWindow } from '../domain/activity-window';
import type {
  FraudCheckPort,
  FraudCheckRequest,
  FraudEvaluationResult,
  FraudRejectionReason,
} from '../interface/fraud-checks.port';

@Injectable()
export class FraudCheckService implements FraudCheckPort {
  private readonly limits: PayLinkConfig['limits'];

  constructor(config: ConfigService) {
    this.limits = config.getOrThrow<PayLinkConfig['limits']>('limits');
  }

  activityWindow(now: Date) {
    const { velocityWindowSeconds, velocityBlockMinutes } = this.limits;
    return activityWindow(now, velocityWindowSeconds, velocityBlockMinutes);
  }

  async evaluate(request: FraudCheckRequest): Promise<FraudEvaluationResult> {
    const reason = this.reasonFor(request);
    return reason ? { allowed: false, reason } : { allowed: true };
  }

  private reasonFor({
    account,
    billAmount,
    totalAmount,
    activity,
  }: FraudCheckRequest): FraudRejectionReason | null {
    if (account.status === 'BLOCKED') {
      return 'ACCOUNT_BLOCKED';
    }
    if (billAmount.lessThan(Money.fromDecimalString(this.limits.minSinglePaymentEgp))) {
      return 'SINGLE_PAYMENT_BELOW_MINIMUM';
    }
    if (billAmount.greaterThan(Money.fromDecimalString(this.limits.maxSinglePaymentEgp))) {
      return 'SINGLE_PAYMENT_ABOVE_MAXIMUM';
    }
    const dailyLimit = Money.fromDecimalString(
      account.verificationLevel === 'VERIFIED'
        ? this.limits.verifiedDailyLimitEgp
        : this.limits.basicDailyLimitEgp,
    );
    if (activity.spentToday.add(totalAmount).greaterThan(dailyLimit)) {
      return 'DAILY_LIMIT_EXCEEDED';
    }
    if (activity.velocityBlockedAt) {
      return 'VELOCITY_BLOCKED';
    }
    if (activity.paymentsInWindow >= this.limits.velocityMaxPayments) {
      return 'VELOCITY_EXCEEDED';
    }
    return null;
  }
}
