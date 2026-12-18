export type BillerResultSource = 'CALLBACK' | 'RETRY' | 'SETTLEMENT' | 'DIRECT';

export type BillerResultOutcome = 'COMPLETED' | 'FAILED';

export type ApplyBillerResultStatus =
  | 'APPLIED'
  | 'IGNORED_DUPLICATE'
  | 'REJECTED_TRANSITION';

export interface ApplyBillerResultInput {
  reference: string;
  outcome: BillerResultOutcome;
  source: BillerResultSource;
  billerReference?: string;
  reason?: string;
}

/**
 * Single entry point that resolves SentToBiller/Unknown payments from
 * asynchronous callbacks, retry queries, or reconciliation settlement files.
 */
export interface PaymentResultPort {
  applyBillerResult(
    input: ApplyBillerResultInput,
  ): Promise<ApplyBillerResultStatus>;
}
