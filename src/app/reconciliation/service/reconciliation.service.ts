import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';

import { DI_TOKENS } from '../../../lib/di/tokens';
import type { DomainEventBus } from '../../../lib/event/domain-event-bus.port';
import type { SettlementUploadedEvent } from '../../../lib/event/domain-events';
import type { AuditPort } from '../../audit/interface/audit.port';
import type { PaymentResultPort } from '../../payment-processing/interface/payment-result.port';
import {
  BillerSettlementStatus,
  DiscrepancyType,
} from '../enum/reconciliation.enum';
import {
  RECONCILIATION_PAYMENT_LOOKUP_PORT,
  type PayLinkPaymentSnapshot,
  type ReconciliationPaymentLookupPort,
} from '../interface/reconciliation-payment-lookup.port';
import type { SettlementRecordEntity } from '../model/settlement-record.entity';
import {
  parseSettlementCsv,
  SettlementCsvValidationError,
} from '../parser/settlement-csv.parser';
import {
  SettlementRecordRepository,
  type SaveSettlementRecordInput,
} from '../repository/settlement-record.repository';

export interface UploadSettlementInput {
  billerId: string;
  billerCode: string;
  settlementDate: string;
  csvContent: string;
  actorId?: string;
}

export interface ReconciliationUploadResult {
  billerId: string;
  billerCode: string;
  settlementDate: string;
  totalParsedRows: number;
  insertedCount: number;
  skippedDuplicates: number;
  resolvedUnknownCount: number;
  discrepancies: SettlementRecordEntity[];
}

export interface ReconciliationDifferenceReport {
  settlementDate: string;
  billerId: string | null;
  totalRecords: number;
  matchedCount: number;
  discrepancyCount: number;
  byDiscrepancyType: Record<DiscrepancyType, number>;
  records: SettlementRecordEntity[];
}

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    private readonly settlementRecordRepository: SettlementRecordRepository,
    @Inject(RECONCILIATION_PAYMENT_LOOKUP_PORT)
    private readonly paymentLookup: ReconciliationPaymentLookupPort,
    @Inject(DI_TOKENS.AUDIT_PORT)
    private readonly auditPort: AuditPort,
    @Inject(DI_TOKENS.DOMAIN_EVENT_BUS)
    private readonly eventBus: DomainEventBus,
    @Optional()
    @Inject(DI_TOKENS.PAYMENT_RESULT_PORT)
    private readonly paymentResultPort?: PaymentResultPort,
  ) {}

  async uploadAndReconcile(
    input: UploadSettlementInput,
  ): Promise<ReconciliationUploadResult> {
    if (!input.billerId?.trim() || !input.billerCode?.trim()) {
      throw new BadRequestException('billerId and billerCode are required');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.settlementDate?.trim() ?? '')) {
      throw new BadRequestException(
        'settlementDate must be formatted as YYYY-MM-DD',
      );
    }

    let parsedRows;
    try {
      parsedRows = parseSettlementCsv(input.csvContent ?? '');
    } catch (error) {
      if (error instanceof SettlementCsvValidationError) {
        throw new BadRequestException({
          message: error.message,
          errors: error.errors,
        });
      }
      throw error;
    }

    const payLinkPayments = await this.paymentLookup.findPaymentsForBillerDate(
      input.billerId,
      input.settlementDate,
    );
    const paymentByRef = new Map<string, PayLinkPaymentSnapshot>(
      payLinkPayments.map((p) => [p.paymentReference, p]),
    );
    const seenInFile = new Set<string>();

    const toSave: SaveSettlementRecordInput[] = [];
    let resolvedUnknownCount = 0;

    for (const row of parsedRows) {
      seenInFile.add(row.paymentReference);
      const internal = paymentByRef.get(row.paymentReference);

      if (!internal) {
        toSave.push({
          billerId: input.billerId,
          settlementDate: input.settlementDate,
          paymentReference: row.paymentReference,
          settlementAmount: row.amount.toDecimalString(),
          billerStatus: row.status,
          discrepancyType: DiscrepancyType.MISSING_IN_PAYLINK,
        });
        continue;
      }

      const internalStatus = internal.status.toUpperCase();

      // US-33 AC3: Unknown payment gets resolved through PaymentResultPort
      if (internalStatus === 'UNKNOWN') {
        if (this.paymentResultPort) {
          await this.paymentResultPort.applyBillerResult({
            reference: row.paymentReference,
            outcome: row.status,
            source: 'SETTLEMENT',
            reason: `Resolved by ${input.billerCode} settlement file for ${input.settlementDate}`,
          });
          resolvedUnknownCount += 1;
        }

        const discrepancyType = internal.billAmount.equals(row.amount)
          ? DiscrepancyType.MATCHED
          : DiscrepancyType.AMOUNT_MISMATCH;

        toSave.push({
          billerId: input.billerId,
          settlementDate: input.settlementDate,
          paymentReference: row.paymentReference,
          settlementAmount: row.amount.toDecimalString(),
          billerStatus: row.status,
          discrepancyType,
        });
        continue;
      }

      // Hard Case 7 & US-33 AC2: Never auto-change Failed/Completed/Refunded/Rejected!
      const statusesMatch =
        (internalStatus === 'COMPLETED' &&
          row.status === BillerSettlementStatus.COMPLETED) ||
        ((internalStatus === 'FAILED' || internalStatus === 'REFUNDED') &&
          row.status === BillerSettlementStatus.FAILED);

      let discrepancyType: DiscrepancyType;
      if (!statusesMatch) {
        discrepancyType = DiscrepancyType.STATUS_MISMATCH;
      } else if (!internal.billAmount.equals(row.amount)) {
        discrepancyType = DiscrepancyType.AMOUNT_MISMATCH;
      } else {
        discrepancyType = DiscrepancyType.MATCHED;
      }

      toSave.push({
        billerId: input.billerId,
        settlementDate: input.settlementDate,
        paymentReference: row.paymentReference,
        settlementAmount: row.amount.toDecimalString(),
        billerStatus: row.status,
        discrepancyType,
      });
    }

    // A file is only proof of absence once its day is over. Same day boundary as
    // the payment lookup (created_at::date, UTC).
    const dayIsOver =
      input.settlementDate < new Date().toISOString().slice(0, 10);

    for (const internal of payLinkPayments) {
      if (seenInFile.has(internal.paymentReference)) {
        continue;
      }
      const internalStatus = internal.status.toUpperCase();

      // US-37 AC2: the biller never received an Unknown payment -> Failed, hold released
      const neverReceived = internalStatus === 'UNKNOWN' && dayIsOver;
      if (neverReceived && this.paymentResultPort) {
        await this.paymentResultPort.applyBillerResult({
          reference: internal.paymentReference,
          outcome: 'FAILED',
          source: 'SETTLEMENT',
          reason: 'The biller did not receive this payment',
        });
        resolvedUnknownCount += 1;
      }

      // US-33 AC4: Completed PayLink payments missing from the settlement file
      if (internalStatus === 'COMPLETED' || neverReceived) {
        toSave.push({
          billerId: input.billerId,
          settlementDate: input.settlementDate,
          paymentReference: internal.paymentReference,
          settlementAmount: internal.billAmount.toDecimalString(),
          billerStatus: BillerSettlementStatus.FAILED,
          discrepancyType: DiscrepancyType.MISSING_IN_FILE,
        });
      }
    }

    const { inserted, skippedDuplicates } =
      await this.settlementRecordRepository.saveIdempotent(toSave);

    await this.auditPort.record({
      actorId: input.actorId?.trim() || 'SUPPORT',
      actorType: 'SUPPORT',
      action: 'UPLOAD_SETTLEMENT_FILE',
      entityType: 'SETTLEMENT_BATCH',
      entityId: `${input.billerId}:${input.settlementDate}`,
      before: null,
      after: {
        billerCode: input.billerCode,
        totalParsedRows: parsedRows.length,
        insertedCount: inserted.length,
        skippedDuplicates,
        resolvedUnknownCount,
      },
      reason: `Settlement upload for ${input.billerCode} on ${input.settlementDate}`,
    });

    await this.eventBus.publish({
      type: 'SettlementUploaded',
      billerCode: input.billerCode,
      settlementDate: input.settlementDate,
      recordCount: inserted.length,
      occurredAt: new Date().toISOString(),
    });

    const allForDay = await this.settlementRecordRepository.findByDate(
      input.settlementDate,
      input.billerId,
    );

    return {
      billerId: input.billerId,
      billerCode: input.billerCode,
      settlementDate: input.settlementDate,
      totalParsedRows: parsedRows.length,
      insertedCount: inserted.length,
      skippedDuplicates,
      resolvedUnknownCount,
      discrepancies: allForDay.filter(
        (r) => r.discrepancyType !== DiscrepancyType.MATCHED,
      ),
    };
  }

  async getDifferenceReport(
    settlementDate: string,
    billerId?: string,
  ): Promise<ReconciliationDifferenceReport> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(settlementDate?.trim() ?? '')) {
      throw new BadRequestException(
        'settlementDate must be formatted as YYYY-MM-DD',
      );
    }

    const records = await this.settlementRecordRepository.findByDate(
      settlementDate,
      billerId,
    );

    const byDiscrepancyType: Record<DiscrepancyType, number> = {
      [DiscrepancyType.MATCHED]: 0,
      [DiscrepancyType.STATUS_MISMATCH]: 0,
      [DiscrepancyType.AMOUNT_MISMATCH]: 0,
      [DiscrepancyType.MISSING_IN_FILE]: 0,
      [DiscrepancyType.MISSING_IN_PAYLINK]: 0,
    };

    for (const record of records) {
      byDiscrepancyType[record.discrepancyType] += 1;
    }

    const matchedCount = byDiscrepancyType[DiscrepancyType.MATCHED];
    return {
      settlementDate,
      billerId: billerId ?? null,
      totalRecords: records.length,
      matchedCount,
      discrepancyCount: records.length - matchedCount,
      byDiscrepancyType,
      records,
    };
  }

  /**
   * Event-driven broker consumer callback for SettlementUploaded events.
   */
  async handleSettlementUploaded(
    event: SettlementUploadedEvent,
  ): Promise<ReconciliationDifferenceReport> {
    const report = await this.getDifferenceReport(event.settlementDate);
    this.logger.log(
      `Processed SettlementUploaded event for ${event.billerCode} (${event.settlementDate}): total=${report.totalRecords}, discrepancies=${report.discrepancyCount}`,
    );
    return report;
  }
}
