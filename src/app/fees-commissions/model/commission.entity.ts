import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { CommissionStatus } from '../enum/fee.enum';

@Entity({ name: 'commissions' })
export class CommissionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'payment_id', type: 'uuid', unique: true })
  paymentId: string;

  @Column({ name: 'agent_id', type: 'uuid' })
  agentId: string;

  @Column({ name: 'fee_amount', type: 'numeric', precision: 14, scale: 2 })
  feeAmount: string;

  @Column({
    name: 'commission_rate',
    type: 'numeric',
    precision: 6,
    scale: 4,
    default: '0.4000',
  })
  commissionRate: string;

  @Column({
    name: 'commission_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
  })
  commissionAmount: string;

  @Column({ type: 'varchar', length: 20, default: CommissionStatus.PENDING })
  status: CommissionStatus;

  @Column({ name: 'credited_at', type: 'timestamptz', nullable: true })
  creditedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
