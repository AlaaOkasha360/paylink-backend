import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';

import type { PayLinkConfig } from '../../../lib/config/app.config';
import { DI_TOKENS } from '../../../lib/di/tokens';
import type { AuditPort } from '../../audit/interface/audit.port';
import {
  AccountStatus,
  AccountType,
  VerificationLevel,
} from '../enum/account.enum';
import type { AccountEntity } from '../model/account.entity';
import type { WalletEntity } from '../model/wallet.entity';
import { AccountRepository } from '../repository/account.repository';
import { WalletRepository } from '../repository/wallet.repository';

export interface RegisterAccountInput {
  fullName: string;
  email: string;
  phone: string;
  locale?: 'en' | 'ar';
  accountType?: AccountType;
}

export interface VerifyAccountInput {
  approved: boolean;
  actorId: string;
  reason: string;
}

export interface RegisteredAccountResult {
  account: AccountEntity;
  wallet: WalletEntity;
}

@Injectable()
export class AccountsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly accountRepository: AccountRepository,
    private readonly walletRepository: WalletRepository,
    private readonly configService: ConfigService<PayLinkConfig, true>,
    @Inject(DI_TOKENS.AUDIT_PORT)
    private readonly auditPort: AuditPort,
  ) {}

  async registerAccount(
    input: RegisterAccountInput,
  ): Promise<RegisteredAccountResult> {
    const fullName = input.fullName?.trim();
    const email = input.email?.trim().toLowerCase();
    const phone = input.phone?.trim();

    if (!fullName || !email || !phone) {
      throw new BadRequestException(
        'fullName, email, and phone are required to register an account',
      );
    }

    const existing = await this.accountRepository.findByEmail(email);
    if (existing) {
      throw new ConflictException(`Account with email ${email} already exists`);
    }

    const limits = this.configService.get('limits', { infer: true });
    const basicDailyLimit = limits?.basicDailyLimitEgp ?? '5000.00';

    return this.dataSource.transaction(async (manager) => {
      const account = await this.accountRepository.createAndSave(
        {
          customerId: `CUS-${randomUUID().slice(0, 8).toUpperCase()}`,
          fullName,
          email,
          phone,
          locale: input.locale === 'ar' ? 'ar' : 'en',
          accountType: input.accountType ?? AccountType.CUSTOMER,
          verificationLevel: VerificationLevel.BASIC,
          status: AccountStatus.ACTIVE,
          dailyLimit: basicDailyLimit,
          blockedUntil: null,
        },
        manager,
      );

      const wallet = await this.walletRepository.createForAccount(
        account.id,
        manager,
      );

      await this.auditPort.record(
        {
          actorId: account.id,
          actorType:
            account.accountType === AccountType.AGENT ? 'AGENT' : 'CUSTOMER',
          action: 'REGISTER_ACCOUNT',
          entityType: 'ACCOUNT',
          entityId: account.id,
          before: null,
          after: {
            verificationLevel: account.verificationLevel,
            dailyLimit: account.dailyLimit,
            walletId: wallet.id,
          },
          reason: 'Customer account registration',
        },
        manager,
      );

      return { account, wallet };
    });
  }

  async getAccountById(accountId: string): Promise<AccountEntity> {
    const account = await this.accountRepository.findById(accountId);
    if (!account) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }
    return account;
  }

  async verifyAccount(
    accountId: string,
    input: VerifyAccountInput,
  ): Promise<AccountEntity> {
    const account = await this.accountRepository.findById(accountId);
    if (!account) {
      throw new NotFoundException(`Account ${accountId} not found`);
    }

    if (!input.approved) {
      return account;
    }

    const limits = this.configService.get('limits', { infer: true });
    const verifiedDailyLimit = limits?.verifiedDailyLimitEgp ?? '30000.00';

    return this.dataSource.transaction(async (manager) => {
      const before = {
        verificationLevel: account.verificationLevel,
        dailyLimit: account.dailyLimit,
      };

      account.verificationLevel = VerificationLevel.VERIFIED;
      account.dailyLimit = verifiedDailyLimit;

      const updated = await this.accountRepository.save(account, manager);

      await this.auditPort.record(
        {
          actorId: input.actorId?.trim() || 'SYSTEM',
          actorType: 'ADMIN',
          action: 'VERIFY_ACCOUNT',
          entityType: 'ACCOUNT',
          entityId: updated.id,
          before,
          after: {
            verificationLevel: updated.verificationLevel,
            dailyLimit: updated.dailyLimit,
          },
          reason: input.reason?.trim() || 'Account verification approved',
        },
        manager,
      );

      return updated;
    });
  }
}
