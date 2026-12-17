import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { BillerServiceType } from '../enum/biller-catalog.enum';

@Entity({ name: 'biller_services' })
export class BillerServiceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'biller_id', type: 'uuid' })
  billerId: string;

  @Column({ name: 'service_name', type: 'varchar', length: 150 })
  serviceName: string;

  @Column({ name: 'service_type', type: 'varchar', length: 30 })
  serviceType: BillerServiceType;

  @Column({
    name: 'min_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '5.00',
  })
  minAmount: string;

  @Column({
    name: 'max_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '10000.00',
  })
  maxAmount: string;

  @Column({ name: 'required_fields', type: 'jsonb', default: () => "'[]'" })
  requiredFields: string[];

  @Column({ name: 'is_enabled', type: 'boolean', default: true })
  isEnabled: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
