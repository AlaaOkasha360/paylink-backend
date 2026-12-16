import { Injectable } from '@nestjs/common';
import type { BillerCallbackLogRecord } from '../model/biller-callback-log.model';

/**
 * Stores every incoming asynchronous callback (including duplicates) for
 * observability and reconciliation auditing. Can be backed by the optional
 * `biller_callback_logs` table once DB migrations are merged.
 */
@Injectable()
export class BillerCallbackLogRepository {
  private readonly records: BillerCallbackLogRecord[] = [];
  private sequence = 0;

  record(
    entry: Omit<BillerCallbackLogRecord, 'id'>,
  ): BillerCallbackLogRecord {
    this.sequence += 1;
    const saved: BillerCallbackLogRecord = {
      id: `CB-LOG-${this.sequence}`,
      ...entry,
    };
    this.records.push(saved);
    return saved;
  }

  findByPaymentReference(paymentReference: string): BillerCallbackLogRecord[] {
    return this.records.filter(
      (item) => item.paymentReference === paymentReference,
    );
  }

  findAll(): BillerCallbackLogRecord[] {
    return [...this.records];
  }

  clear(): void {
    this.records.length = 0;
    this.sequence = 0;
  }
}
