import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

import {
  AccountStatus,
  AccountType,
  VerificationLevel,
} from '../enum/account.enum';

@Entity({ name: 'accounts' })
export class AccountEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'customer_id', type: 'varchar', length: 100, unique: true })
  customerId: string;

  @Column({ name: 'full_name', type: 'varchar', length: 255 })
  fullName: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email: string;

  @Column({ type: 'varchar', length: 30 })
  phone: string;

  @Column({ type: 'varchar', length: 2, default: 'en' })
  locale: 'en' | 'ar';

  @Column({
    name: 'account_type',
    type: 'varchar',
    length: 20,
    default: AccountType.CUSTOMER,
  })
  accountType: AccountType;

  @Column({
    name: 'verification_level',
    type: 'varchar',
    length: 20,
    default: VerificationLevel.BASIC,
  })
  verificationLevel: VerificationLevel;

  @Column({
    type: 'varchar',
    length: 20,
    default: AccountStatus.ACTIVE,
  })
  status: AccountStatus;

  @Column({
    name: 'daily_limit',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '5000.00',
  })
  dailyLimit: string;

  @Column({ name: 'blocked_until', type: 'timestamptz', nullable: true })
  blockedUntil: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
