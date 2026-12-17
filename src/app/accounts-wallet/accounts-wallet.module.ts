import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { DI_TOKENS } from '../../lib/di/tokens';
import { AuditModule } from '../audit/audit.module';
import { AccountsController } from './controller/accounts.controller';
import { WalletsController } from './controller/wallets.controller';
import { AccountEntity } from './model/account.entity';
import { LedgerEntryEntity } from './model/ledger-entry.entity';
import { WalletEntity } from './model/wallet.entity';
import { AccountRepository } from './repository/account.repository';
import { LedgerEntryRepository } from './repository/ledger-entry.repository';
import { WalletRepository } from './repository/wallet.repository';
import { AccountContactService } from './service/account-contact.service';
import { AccountsService } from './service/accounts.service';
import { WalletService } from './service/wallet.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([AccountEntity, WalletEntity, LedgerEntryEntity]),
    AuditModule,
  ],
  controllers: [AccountsController, WalletsController],
  providers: [
    AccountRepository,
    WalletRepository,
    LedgerEntryRepository,
    AccountsService,
    WalletService,
    AccountContactService,
    {
      provide: DI_TOKENS.WALLET_PORT,
      useExisting: WalletService,
    },
    {
      provide: DI_TOKENS.ACCOUNT_CONTACT_PORT,
      useExisting: AccountContactService,
    },
  ],
  exports: [DI_TOKENS.WALLET_PORT, DI_TOKENS.ACCOUNT_CONTACT_PORT],
})
export class AccountsWalletModule {}
