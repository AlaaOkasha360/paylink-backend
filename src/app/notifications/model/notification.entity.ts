import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import type { NotificationChannel } from '../interface/notification-provider.port';
import { NotificationStatus } from '../enum/notification-status.enum';

@Entity({ name: 'notifications' })
export class NotificationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    name: 'payment_reference',
    type: 'varchar',
    length: 100,
  })
  paymentReference: string;

  @Column({
    name: 'account_id',
    type: 'uuid',
  })
  accountId: string;

  @Column({
    type: 'varchar',
    length: 10,
  })
  channel: NotificationChannel;

  @Column({
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  recipient: string | null;

  @Column({
    type: 'varchar',
    length: 2,
    nullable: true,
  })
  locale: 'en' | 'ar' | null;

  @Column({
    type: 'text',
  })
  body: string;

  @Column({
    type: 'varchar',
    length: 20,
    default: NotificationStatus.PENDING,
  })
  status: NotificationStatus;

  @Column({
    type: 'int',
    default: 0,
  })
  attempts: number;

  @Column({
    name: 'last_error',
    type: 'text',
    nullable: true,
  })
  lastError: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
  })
  createdAt: Date;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'timestamptz',
  })
  updatedAt: Date;
}
