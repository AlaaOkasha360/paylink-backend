import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PayLinkConfig } from '../../../lib/config/app.config';
import { Money } from '../../../lib/utils/money';
import { activityWindow } from '../domain/activity-window';
import { buildFraudChain } from '../domain/rule/fraud-chain.factory';
import type { FraudRule } from '../domain/rule/fraud-rule';
import type {
  FraudCheckPort,
  FraudCheckRequest,
  FraudEvaluationResult,
} from '../interface/fraud-checks.port';

@Injectable()
export class FraudCheckService implements FraudCheckPort {
  private readonly limits: PayLinkConfig['limits'];
  private readonly chain: FraudRule;

  constructor(config: ConfigService) {
    this.limits = config.getOrThrow<PayLinkConfig['limits']>('limits');
    this.chain = buildFraudChain({
      minSinglePayment: Money.fromDecimalString(this.limits.minSinglePaymentEgp),
      maxSinglePayment: Money.fromDecimalString(this.limits.maxSinglePaymentEgp),
      basicDailyLimit: Money.fromDecimalString(this.limits.basicDailyLimitEgp),
      verifiedDailyLimit: Money.fromDecimalString(this.limits.verifiedDailyLimitEgp),
      velocityMaxPayments: this.limits.velocityMaxPayments,
    });
  }

  activityWindow(now: Date) {
    const { velocityWindowSeconds, velocityBlockMinutes } = this.limits;
    return activityWindow(now, velocityWindowSeconds, velocityBlockMinutes);
  }

  async evaluate(request: FraudCheckRequest): Promise<FraudEvaluationResult> {
    const reason = this.chain.handle(request);
    return reason ? { allowed: false, reason } : { allowed: true };
  }
}
