import type { FraudCheckRequest } from '../../interface/fraud-checks.port';
import { BaseFraudRule } from './fraud-rule';

export class VelocityRule extends BaseFraudRule {
  constructor(private readonly maxPayments: number) {
    super();
  }

  protected check({ activity }: FraudCheckRequest) {
    // A separate reason, so that attempts during a block do not push its end further away.
    if (activity.velocityBlockedAt) return 'VELOCITY_BLOCKED';
    return activity.paymentsInWindow >= this.maxPayments ? 'VELOCITY_EXCEEDED' : null;
  }
}
