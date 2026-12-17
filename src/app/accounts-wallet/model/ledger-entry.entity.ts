import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { LedgerBalanceType, LedgerEntryType } from '../enum/ledger.enum';

/**
 * Immutable append-only ledger entry. Balances are computed as the exact sum
 * of all entries for a wallet.
 */
@Entity({ name: 'ledger_entries' })
export class LedgerEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'wallet_id', type: 'uuid' })
  walletId: string;

  @Column({ name: 'entry_type', type: 'varchar', length: 30 })
  entryType: LedgerEntryType;

  @Column({ name: 'balance_type', type: 'varchar', length: 20 })
  balanceType: LedgerBalanceType;

  @Column({ type: 'numeric', precision: 14, scale: 2 })
  amount: string;

  @Column({ name: 'reference_id', type: 'varchar', length: 100 })
  referenceId: string;

  @Column({ type: 'text' })
  description: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
