import type { FraudCheckRequest } from '../../interface/fraud-checks.port';
import { BaseFraudRule } from './fraud-rule';

export class BlockedAccountRule extends BaseFraudRule {
  protected check({ account }: FraudCheckRequest) {
    return account.status === 'BLOCKED' ? 'ACCOUNT_BLOCKED' : null;
  }
}
