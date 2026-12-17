import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';

@Entity({ name: 'wallets' })
export class WalletEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'account_id', type: 'uuid', unique: true })
  accountId: string;

  @Column({ type: 'varchar', length: 3, default: 'EGP' })
  currency: 'EGP';

  /**
   * Materialized snapshot derived strictly from ledger_entries inside the same
   * database transaction; never overwritten independently of a ledger entry.
   */
  @Column({
    name: 'available_balance',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '0.00',
  })
  availableBalance: string;

  @Column({
    name: 'held_balance',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: '0.00',
  })
  heldBalance: string;

  @VersionColumn({ default: 1 })
  version: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
