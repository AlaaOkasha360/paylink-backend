import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { FeeModel } from '../enum/fee.enum';
import type { ServiceType } from '../interface/fees-commissions.port';

@Entity({ name: 'fee_configurations' })
export class FeeConfigurationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'service_type', type: 'varchar', length: 30, unique: true })
  serviceType: ServiceType;

  @Column({ name: 'fee_model', type: 'varchar', length: 30 })
  feeModel: FeeModel;

  @Column({
    name: 'fixed_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
  })
  fixedAmount: string | null;

  @Column({
    name: 'percentage_rate',
    type: 'numeric',
    precision: 8,
    scale: 4,
    nullable: true,
  })
  percentageRate: string | null;

  @Column({
    name: 'minimum_fee',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
  })
  minimumFee: string | null;

  @Column({
    name: 'tier_threshold',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
  })
  tierThreshold: string | null;

  @Column({
    name: 'tier_low_fee',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
  })
  tierLowFee: string | null;

  @Column({
    name: 'tier_high_fee',
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
  })
  tierHighFee: string | null;

  @Column({ name: 'is_promo_active', type: 'boolean', default: false })
  isPromoActive: boolean;

  @Column({ name: 'promo_biller_id', type: 'uuid', nullable: true })
  promoBillerId: string | null;

  @Column({ name: 'promo_start_date', type: 'date', nullable: true })
  promoStartDate: string | null;

  @Column({ name: 'promo_end_date', type: 'date', nullable: true })
  promoEndDate: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
