import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import { BillerProtocol, BillerStatus } from '../enum/biller-catalog.enum';

@Entity({ name: 'billers' })
export class BillerEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 50, unique: true })
  code: string;

  @Column({ type: 'varchar', length: 30 })
  protocol: BillerProtocol;

  @Column({ type: 'varchar', length: 20, default: BillerStatus.ACTIVE })
  status: BillerStatus;

  @Column({ name: 'timeout_seconds', type: 'int', default: 10 })
  timeoutSeconds: number;

  @Column({ name: 'is_enabled', type: 'boolean', default: true })
  isEnabled: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
