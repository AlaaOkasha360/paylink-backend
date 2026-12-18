import { Inject, Injectable } from '@nestjs/common';

import { TransactionRunner } from '../../../lib/db/transaction-runner';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { DomainError } from '../../../lib/error/domain.error';
import type { AuditPort } from '../../audit/interface/audit.port';
import { AccountStatus } from '../enum/account.enum';
import type { AccountPort, PaymentAccount } from '../interface/account.port';
import { AccountEntity } from '../model/account.entity';
import { WalletEntity } from '../model/wallet.entity';

/**
 * The AccountPort used by Payment Processing. It works through the TransactionRunner,
 * so a block or unblock joins the transaction of the caller.
 */
@Injectable()
export class AccountPortService implements AccountPort {
  constructor(
    private readonly transaction: TransactionRunner,
    @Inject(DI_TOKENS.AUDIT_PORT) private readonly audit: AuditPort,
  ) {}

  async findForPayment(accountId: string): Promise<PaymentAccount | null> {
    const manager = this.transaction.manager();
    const account = await manager.findOneBy(AccountEntity, { id: accountId });
    if (!account) return null;
    const wallet = await manager.findOneBy(WalletEntity, { accountId });
    if (!wallet) return null;

    return {
      accountId: account.id,
      walletId: wallet.id,
      accountType: account.accountType,
      verificationLevel: account.verificationLevel,
      status: account.status,
    };
  }

  block(accountId: string, actorId: string, reason: string): Promise<void> {
    return this.changeStatus(accountId, AccountStatus.BLOCKED, 'BLOCK_ACCOUNT', actorId, reason);
  }

  unblock(accountId: string, actorId: string, reason: string): Promise<void> {
    return this.changeStatus(accountId, AccountStatus.ACTIVE, 'UNBLOCK_ACCOUNT', actorId, reason);
  }

  private changeStatus(
    accountId: string,
    status: AccountStatus,
    action: string,
    actorId: string,
    reason: string,
  ): Promise<void> {
    return this.transaction.run(async () => {
      const manager = this.transaction.manager();
      const account = await manager.findOne(AccountEntity, {
        where: { id: accountId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!account) throw new DomainError('ACCOUNT_NOT_FOUND', `Account ${accountId} not found`);
      if (account.status === status) return;

      const before = { status: account.status, blockedUntil: account.blockedUntil };
      account.status = status;
      account.blockedUntil = null;
      await manager.save(account);

      await this.audit.record(
        {
          actorId,
          actorType: 'SUPPORT',
          action,
          entityType: 'ACCOUNT',
          entityId: account.id,
          before,
          after: { status, blockedUntil: null },
          reason,
        },
        manager,
      );
    });
  }
}
