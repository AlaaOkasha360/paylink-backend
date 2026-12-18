import type { FraudCheckRequest, FraudRejectionReason } from '../../interface/fraud-checks.port';

export interface FraudRule {
  /** Sets the following rule and returns it, so that rules can be linked in one line. */
  setNext(next: FraudRule): FraudRule;
  /** The first rejection reason in the chain, or null when every rule passes. */
  handle(request: FraudCheckRequest): FraudRejectionReason | null;
}

/** Chain of Responsibility: a rule rejects the payment or passes it to the next one. */
export abstract class BaseFraudRule implements FraudRule {
  private next: FraudRule | null = null;

  setNext(next: FraudRule): FraudRule {
    this.next = next;
    return next;
  }

  handle(request: FraudCheckRequest): FraudRejectionReason | null {
    return this.check(request) ?? this.next?.handle(request) ?? null;
  }

  protected abstract check(request: FraudCheckRequest): FraudRejectionReason | null;
}
