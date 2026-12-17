import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';

import { Money } from '../../../lib/utils/money';
import type {
  PayLinkPaymentSnapshot,
  ReconciliationPaymentLookupPort,
} from '../interface/reconciliation-payment-lookup.port';
import { SettlementRecordEntity } from '../model/settlement-record.entity';

export interface SaveSettlementRecordInput {
  billerId: string;
  settlementDate: string;
  paymentReference: string;
  settlementAmount: string;
  billerStatus: SettlementRecordEntity['billerStatus'];
  discrepancyType: SettlementRecordEntity['discrepancyType'];
}

@Injectable()
export class SettlementRecordRepository
  implements ReconciliationPaymentLookupPort
{
  constructor(
    @InjectRepository(SettlementRecordEntity)
    private readonly repository: Repository<SettlementRecordEntity>,
  ) {}

  /**
   * Idempotently inserts settlement records for (billerId, settlementDate, paymentReference).
   * Re-uploading the same valid settlement file creates 0 duplicate rows (US-33 AC1).
   */
  async saveIdempotent(
    records: ReadonlyArray<SaveSettlementRecordInput>,
  ): Promise<{ inserted: SettlementRecordEntity[]; skippedDuplicates: number }> {
    const inserted: SettlementRecordEntity[] = [];
    let skippedDuplicates = 0;

    for (const record of records) {
      const existing = await this.repository.findOne({
        where: {
          billerId: record.billerId,
          settlementDate: record.settlementDate,
          paymentReference: record.paymentReference,
        },
      });

      if (existing) {
        skippedDuplicates += 1;
        continue;
      }

      const entity = this.repository.create(record);
      inserted.push(await this.repository.save(entity));
    }

    return { inserted, skippedDuplicates };
  }

  async findByDate(
    settlementDate: string,
    billerId?: string,
  ): Promise<SettlementRecordEntity[]> {
    return this.repository.find({
      where: billerId ? { settlementDate, billerId } : { settlementDate },
      order: { paymentReference: 'ASC' },
    });
  }

  /**
   * Read-only query against payments for reconciliation reporting
   * (permitted by ADR 0003 without importing payment-processing entities).
   */
  async findPaymentsForBillerDate(
    billerId: string,
    settlementDate: string,
  ): Promise<PayLinkPaymentSnapshot[]> {
    const rows: Array<{
      payment_reference: string;
      bill_amount: string;
      status: string;
    }> = await this.repository.manager.query(
      `
        SELECT payment_reference, bill_amount::text AS bill_amount, status
        FROM payments
        WHERE biller_id = $1
          AND created_at::date = $2::date
      `,
      [billerId, settlementDate],
    );

    return rows.map((row) => ({
      paymentReference: row.payment_reference,
      billAmount: Money.fromDecimalString(row.bill_amount),
      status: row.status,
    }));
  }
}
