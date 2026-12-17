import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

import {
  BillerSettlementStatus,
  DiscrepancyType,
} from '../enum/reconciliation.enum';

@Entity({ name: 'settlement_records' })
export class SettlementRecordEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'biller_id', type: 'uuid' })
  billerId: string;

  @Column({ name: 'settlement_date', type: 'date' })
  settlementDate: string;

  @Column({ name: 'payment_reference', type: 'varchar', length: 100 })
  paymentReference: string;

  @Column({
    name: 'settlement_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
  })
  settlementAmount: string;

  @Column({ name: 'biller_status', type: 'varchar', length: 30 })
  billerStatus: BillerSettlementStatus;

  @Column({ name: 'discrepancy_type', type: 'varchar', length: 40 })
  discrepancyType: DiscrepancyType;

  @CreateDateColumn({ name: 'processed_at', type: 'timestamptz' })
  processedAt: Date;
}
