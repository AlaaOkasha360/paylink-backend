import type { ApplyBillerResultStatus } from '../../payment-processing/interface/payment-result.port';

/**
 * Audit record of every asynchronous biller callback received by PayLink,
 * including duplicate callbacks that are safely ignored (Hard Case 6).
 */
export interface BillerCallbackLogRecord {
  id: string;
  billerCode: string;
  eventId?: string;
  paymentReference: string;
  billerReference?: string;
  rawStatus: string;
  applyResult: ApplyBillerResultStatus;
  isDuplicate: boolean;
  rawPayload: Record<string, unknown>;
  receivedAt: Date;
}
