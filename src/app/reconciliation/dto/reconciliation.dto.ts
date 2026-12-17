import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import {
  BillerSettlementStatus,
  DiscrepancyType,
} from '../enum/reconciliation.enum';
import type { SettlementRecordEntity } from '../model/settlement-record.entity';

export class UploadSettlementDto {
  @ApiProperty({ example: '7b7f5d22-4c2b-47c3-b592-1973c0f82101' })
  billerId!: string;

  @ApiProperty({ example: 'electroco' })
  billerCode!: string;

  @ApiProperty({ example: '2026-12-17' })
  settlementDate!: string;

  @ApiProperty({
    description: 'CSV payload with header: payment_reference,amount,status',
    example: 'payment_reference,amount,status\nPAY-1001,350.00,COMPLETED',
  })
  csvContent!: string;

  @ApiPropertyOptional({ example: 'support-1' })
  actorId?: string;
}

export class SettlementRecordResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  billerId!: string;

  @ApiProperty({ example: '2026-12-17' })
  settlementDate!: string;

  @ApiProperty({ example: 'PAY-1001' })
  paymentReference!: string;

  @ApiProperty({ example: '350.00' })
  settlementAmount!: string;

  @ApiProperty({ enum: BillerSettlementStatus })
  billerStatus!: BillerSettlementStatus;

  @ApiProperty({ enum: DiscrepancyType })
  discrepancyType!: DiscrepancyType;

  @ApiProperty({ example: '2026-12-17T00:00:00.000Z' })
  processedAt!: string;

  static fromEntity(
    entity: SettlementRecordEntity,
  ): SettlementRecordResponseDto {
    return {
      id: entity.id,
      billerId: entity.billerId,
      settlementDate: entity.settlementDate,
      paymentReference: entity.paymentReference,
      settlementAmount: entity.settlementAmount,
      billerStatus: entity.billerStatus,
      discrepancyType: entity.discrepancyType,
      processedAt: entity.processedAt.toISOString(),
    };
  }
}

export class UploadSettlementResponseDto {
  @ApiProperty()
  billerId!: string;

  @ApiProperty({ example: 'electroco' })
  billerCode!: string;

  @ApiProperty({ example: '2026-12-17' })
  settlementDate!: string;

  @ApiProperty({ example: 10 })
  totalParsedRows!: number;

  @ApiProperty({ example: 10 })
  insertedCount!: number;

  @ApiProperty({ example: 0 })
  skippedDuplicates!: number;

  @ApiProperty({ example: 1 })
  resolvedUnknownCount!: number;

  @ApiProperty({ type: [SettlementRecordResponseDto] })
  discrepancies!: SettlementRecordResponseDto[];
}

export class ReconciliationReportResponseDto {
  @ApiProperty({ example: '2026-12-17' })
  settlementDate!: string;

  @ApiPropertyOptional({ nullable: true })
  billerId!: string | null;

  @ApiProperty({ example: 10 })
  totalRecords!: number;

  @ApiProperty({ example: 9 })
  matchedCount!: number;

  @ApiProperty({ example: 1 })
  discrepancyCount!: number;

  @ApiProperty({ type: Object })
  byDiscrepancyType!: Record<DiscrepancyType, number>;

  @ApiProperty({ type: [SettlementRecordResponseDto] })
  records!: SettlementRecordResponseDto[];
}
