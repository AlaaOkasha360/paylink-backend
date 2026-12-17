import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import {
  LedgerBalanceType,
  LedgerEntryType,
  TopUpMethod,
} from '../enum/ledger.enum';
import type { WalletBalances } from '../interface/accounts-wallet.port';
import type { LedgerEntryEntity } from '../model/ledger-entry.entity';

export class TopUpWalletDto {
  @ApiProperty({
    description: 'Exact decimal amount in EGP (up to 2 decimal places)',
    example: '200.00',
  })
  amount!: string;

  @ApiProperty({
    enum: TopUpMethod,
    example: TopUpMethod.SIMULATED_CARD,
  })
  method!: TopUpMethod;

  @ApiPropertyOptional({
    description: 'Optional external top-up reference',
    example: 'TOPUP-20261217-01',
  })
  reference?: string;

  @ApiPropertyOptional({
    description: 'Actor performing the top-up (e.g. agent ID for agent cash)',
    example: 'agent-101',
  })
  actorId?: string;

  @ApiPropertyOptional({
    description:
      'Set false to simulate a declined card or unconfirmed agent cash top-up',
    default: true,
  })
  confirmed?: boolean;
}

export class WalletBalanceResponseDto {
  @ApiProperty({ example: '2b8e21a2-7b31-428d-8fd2-3d120829fa10' })
  walletId!: string;

  @ApiProperty({ example: '7b7f5d22-4c2b-47c3-b592-1973c0f82101' })
  accountId!: string;

  @ApiProperty({ example: 'EGP' })
  currency!: 'EGP';

  @ApiProperty({ example: '120.50' })
  availableBalance!: string;

  @ApiProperty({ example: '30.25' })
  heldBalance!: string;

  static fromBalances(balances: WalletBalances): WalletBalanceResponseDto {
    return {
      walletId: balances.walletId,
      accountId: balances.accountId,
      currency: balances.currency,
      availableBalance: balances.availableBalance.toDecimalString(),
      heldBalance: balances.heldBalance.toDecimalString(),
    };
  }
}

export class TopUpWalletResponseDto {
  @ApiProperty({ enum: ['COMPLETED', 'REJECTED'], example: 'COMPLETED' })
  status!: 'COMPLETED' | 'REJECTED';

  @ApiProperty({ example: 'TOPUP-20261217-01' })
  reference!: string;

  @ApiProperty({ type: WalletBalanceResponseDto })
  balances!: WalletBalanceResponseDto;
}

export class LedgerTransactionResponseDto {
  @ApiProperty({ example: '5f1b77c2-9d7a-4b40-9f18-8c00201f98ab' })
  id!: string;

  @ApiProperty({ example: '2b8e21a2-7b31-428d-8fd2-3d120829fa10' })
  walletId!: string;

  @ApiProperty({ enum: LedgerEntryType, example: LedgerEntryType.TOP_UP })
  entryType!: LedgerEntryType;

  @ApiProperty({ enum: LedgerBalanceType, example: LedgerBalanceType.AVAILABLE })
  balanceType!: LedgerBalanceType;

  @ApiProperty({ example: '200.00' })
  amount!: string;

  @ApiProperty({ example: 'TOPUP-20261217-01' })
  referenceId!: string;

  @ApiProperty({ example: 'Wallet top-up via SIMULATED_CARD' })
  description!: string;

  @ApiProperty({ example: '2026-12-17T00:00:00.000Z' })
  createdAt!: string;

  static fromEntity(entity: LedgerEntryEntity): LedgerTransactionResponseDto {
    return {
      id: entity.id,
      walletId: entity.walletId,
      entryType: entity.entryType,
      balanceType: entity.balanceType,
      amount: entity.amount,
      referenceId: entity.referenceId,
      description: entity.description,
      createdAt: entity.createdAt.toISOString(),
    };
  }
}
