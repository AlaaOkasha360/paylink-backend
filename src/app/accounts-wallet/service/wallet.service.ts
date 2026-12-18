import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';

import type { PayLinkConfig } from '../../../lib/config/app.config';
import { TransactionRunner } from '../../../lib/db/transaction-runner';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { DomainError } from '../../../lib/error/domain.error';
import { Money } from '../../../lib/utils/money';
import type { AuditActorType, AuditPort } from '../../audit/interface/audit.port';
import {
  buildCreditPostings,
  buildFinalizeChargePostings,
  buildHoldPostings,
  buildReleaseHoldPostings,
  buildTopUpPostings,
  computeBalancesFromLedger,
  LedgerInvariantError,
  type LedgerPosting,
} from '../domain/ledger/ledger-calculator';
import { LedgerEntryType, TopUpMethod } from '../enum/ledger.enum';
import type {
  WalletBalances,
  WalletPort,
} from '../interface/accounts-wallet.port';
import type { LedgerEntryEntity } from '../model/ledger-entry.entity';
import type { WalletEntity } from '../model/wallet.entity';
import { LedgerEntryRepository } from '../repository/ledger-entry.repository';
import { WalletRepository } from '../repository/wallet.repository';

export interface TopUpWalletInput {
  amount: string;
  method: TopUpMethod;
  reference?: string;
  actorId?: string;
  confirmed?: boolean;
}

export interface TopUpWalletResult {
  status: 'COMPLETED' | 'REJECTED';
  reference: string;
  balances: WalletBalances;
}

@Injectable()
export class WalletService implements WalletPort {
  constructor(
    private readonly transaction: TransactionRunner,
    private readonly walletRepository: WalletRepository,
    private readonly ledgerEntryRepository: LedgerEntryRepository,
    private readonly configService: ConfigService<PayLinkConfig, true>,
    @Inject(DI_TOKENS.AUDIT_PORT)
    private readonly auditPort: AuditPort,
  ) {}

  async getBalances(accountId: string): Promise<WalletBalances> {
    const wallet = await this.walletRepository.findByAccountId(accountId);
    if (!wallet) {
      throw new NotFoundException(`Wallet for account ${accountId} not found`);
    }

    const entries = await this.ledgerEntryRepository.findByWalletId(wallet.id);
    const computed = this.computeFromEntities(entries);

    return {
      walletId: wallet.id,
      accountId: wallet.accountId,
      currency: wallet.currency,
      availableBalance: computed.availableBalance,
      heldBalance: computed.heldBalance,
    };
  }

  async getTransactions(accountId: string): Promise<LedgerEntryEntity[]> {
    const wallet = await this.walletRepository.findByAccountId(accountId);
    if (!wallet) {
      throw new NotFoundException(`Wallet for account ${accountId} not found`);
    }

    return this.ledgerEntryRepository.findByWalletId(wallet.id);
  }

  async topUpWallet(
    accountId: string,
    input: TopUpWalletInput,
  ): Promise<TopUpWalletResult> {
    let amount: Money;
    try {
      amount = Money.fromDecimalString(input.amount);
    } catch {
      throw new BadRequestException(`Invalid decimal amount: "${input.amount}"`);
    }

    if (!amount.isPositive()) {
      throw new BadRequestException('Top-up amount must be greater than 0.00');
    }

    const method = input.method;
    if (
      method !== TopUpMethod.SIMULATED_CARD &&
      method !== TopUpMethod.AGENT_CASH
    ) {
      throw new BadRequestException(`Unsupported top-up method: ${String(method)}`);
    }

    const reference =
      input.reference?.trim() || `TOPUP-${randomUUID().slice(0, 8).toUpperCase()}`;

    // US-5 & US-6: failed card or unconfirmed agent cash must not alter balance.
    if (input.confirmed === false) {
      const balances = await this.getBalances(accountId);
      return {
        status: 'REJECTED',
        reference,
        balances,
      };
    }

    const balances = await this.transaction.run(async () => {
      const manager = this.transaction.manager();
      const wallet = await this.walletRepository.findByAccountIdForUpdate(
        accountId,
        manager,
      );
      if (!wallet) {
        throw new NotFoundException(`Wallet for account ${accountId} not found`);
      }

      const postings = this.runDomainRule(() =>
        buildTopUpPostings(amount, reference, method),
      );

      const actorType: AuditActorType =
        method === TopUpMethod.AGENT_CASH ? 'AGENT' : 'CUSTOMER';

      return this.applyPostingsInTransaction(wallet, postings, manager, {
        actorId: input.actorId?.trim() || accountId,
        actorType,
        action: 'WALLET_TOP_UP',
        reason: `Top-up ${amount.toDecimalString()} EGP via ${method} (${reference})`,
      });
    });

    return {
      status: 'COMPLETED',
      reference,
      balances,
    };
  }

  async holdFunds(
    walletId: string,
    amount: Money,
    reference: string,
    actorId: string,
  ): Promise<void> {
    await this.transaction.run(async () => {
      const manager = this.transaction.manager();
      const wallet = await this.lockWalletOrThrow(walletId, manager);
      const existing = await this.ledgerEntryRepository.findByWalletId(
        wallet.id,
        manager,
      );
      const before = this.computeFromEntities(existing);

      const postings = this.runDomainRule(() =>
        buildHoldPostings(before.availableBalance, amount, reference),
      );

      await this.applyPostingsInTransaction(wallet, postings, manager, {
        actorId,
        actorType: 'CUSTOMER',
        action: 'HOLD_FUNDS',
        reason: `Hold ${amount.toDecimalString()} EGP for payment ${reference}`,
      });
    });
  }

  async releaseHold(
    walletId: string,
    amount: Money,
    reference: string,
    actorId: string,
    reason: string,
  ): Promise<void> {
    await this.transaction.run(async () => {
      const manager = this.transaction.manager();
      const wallet = await this.lockWalletOrThrow(walletId, manager);
      const existing = await this.ledgerEntryRepository.findByWalletId(
        wallet.id,
        manager,
      );
      const before = this.computeFromEntities(existing);

      const postings = this.runDomainRule(() =>
        buildReleaseHoldPostings(before.heldBalance, amount, reference, reason),
      );

      await this.applyPostingsInTransaction(wallet, postings, manager, {
        actorId,
        actorType: 'SYSTEM',
        action: 'RELEASE_HOLD',
        reason: `${reason} (${reference})`,
      });
    });
  }

  async finalizeCharge(
    walletId: string,
    billAmount: Money,
    fee: Money,
    agentId: string | null,
    reference: string,
  ): Promise<void> {
    await this.transaction.run(async () => {
      const manager = this.transaction.manager();
      const wallet = await this.lockWalletOrThrow(walletId, manager);
      const existing = await this.ledgerEntryRepository.findByWalletId(
        wallet.id,
        manager,
      );
      const before = this.computeFromEntities(existing);

      const postings = this.runDomainRule(() =>
        buildFinalizeChargePostings(before.heldBalance, billAmount, fee, reference),
      );

      await this.applyPostingsInTransaction(wallet, postings, manager, {
        actorId: 'SYSTEM',
        actorType: 'SYSTEM',
        action: 'FINAL_CHARGE',
        reason: `Finalize payment ${reference} (bill ${billAmount.toDecimalString()} EGP, fee ${fee.toDecimalString()} EGP)`,
      });

      if (agentId && fee.isPositive()) {
        const feesConfig = this.configService.get('fees', { infer: true });
        const rate = feesConfig?.agentCommissionRate ?? '0.40';
        const commission = fee.multiplyRateHalfUp(rate);

        if (commission.isPositive()) {
          const agentWallet =
            await this.walletRepository.findByAccountIdForUpdate(
              agentId,
              manager,
            );
          if (agentWallet) {
            const commissionPostings = buildCreditPostings(
              commission,
              reference,
              LedgerEntryType.AGENT_COMMISSION,
              `Agent commission (${rate}) for payment ${reference}`,
            );

            await this.applyPostingsInTransaction(
              agentWallet,
              commissionPostings,
              manager,
              {
                actorId: 'SYSTEM',
                actorType: 'SYSTEM',
                action: 'AGENT_COMMISSION',
                reason: `Credit ${commission.toDecimalString()} EGP commission to agent ${agentId} for ${reference}`,
              },
            );
          }
        }
      }
    });
  }

  async credit(
    walletId: string,
    amount: Money,
    reference: string,
    actorId: string,
    reason: string,
  ): Promise<void> {
    await this.transaction.run(async () => {
      const manager = this.transaction.manager();
      const wallet = await this.lockWalletOrThrow(walletId, manager);
      const postings = this.runDomainRule(() =>
        buildCreditPostings(amount, reference, LedgerEntryType.REFUND, reason),
      );

      await this.applyPostingsInTransaction(wallet, postings, manager, {
        actorId,
        actorType: 'SYSTEM',
        action: 'CREDIT_WALLET',
        reason: `${reason} (${reference})`,
      });
    });
  }

  private async lockWalletOrThrow(
    walletId: string,
    manager: EntityManager,
  ): Promise<WalletEntity> {
    const wallet = await this.walletRepository.findByIdForUpdate(
      walletId,
      manager,
    );
    if (!wallet) {
      throw new NotFoundException(`Wallet ${walletId} not found`);
    }
    return wallet;
  }

  private computeFromEntities(entries: ReadonlyArray<LedgerEntryEntity>) {
    return computeBalancesFromLedger(
      entries.map((entry) => ({
        balanceType: entry.balanceType,
        amount: Money.fromDecimalString(entry.amount),
      })),
    );
  }

  private runDomainRule<T>(fn: () => T): T {
    try {
      return fn();
    } catch (error) {
      if (error instanceof LedgerInvariantError) {
        if (error.code === 'INSUFFICIENT_FUNDS') {
          throw new DomainError('INSUFFICIENT_FUNDS', error.message);
        }
        throw new ConflictException({
          code: error.code,
          message: error.message,
        });
      }
      throw error;
    }
  }

  /**
   * Appends immutable ledger entries, recomputes wallet balances strictly from
   * the ledger, updates wallet snapshot/version, and records an audit_logs row
   * for EVERY ledger entry inside the exact same DB transaction (FR-5, FR-25).
   */
  private async applyPostingsInTransaction(
    wallet: WalletEntity,
    postings: ReadonlyArray<LedgerPosting>,
    manager: EntityManager,
    auditMeta: {
      actorId: string;
      actorType: AuditActorType;
      action: string;
      reason: string;
    },
  ): Promise<WalletBalances> {
    const priorEntries = await this.ledgerEntryRepository.findByWalletId(
      wallet.id,
      manager,
    );
    const beforeBalances = this.computeFromEntities(priorEntries);

    const savedEntries = await this.ledgerEntryRepository.appendEntries(
      wallet.id,
      postings,
      manager,
    );

    const afterBalances = this.computeFromEntities([
      ...priorEntries,
      ...savedEntries,
    ]);

    wallet.availableBalance = afterBalances.availableBalance.toDecimalString();
    wallet.heldBalance = afterBalances.heldBalance.toDecimalString();
    await this.walletRepository.save(wallet, manager);

    for (const savedEntry of savedEntries) {
      await this.auditPort.record(
        {
          actorId: auditMeta.actorId,
          actorType: auditMeta.actorType,
          action: auditMeta.action,
          entityType: 'LEDGER_ENTRY',
          entityId: savedEntry.id,
          before: {
            walletId: wallet.id,
            availableBalance: beforeBalances.availableBalance.toDecimalString(),
            heldBalance: beforeBalances.heldBalance.toDecimalString(),
          },
          after: {
            walletId: wallet.id,
            entryType: savedEntry.entryType,
            balanceType: savedEntry.balanceType,
            amount: savedEntry.amount,
            referenceId: savedEntry.referenceId,
            availableBalance: afterBalances.availableBalance.toDecimalString(),
            heldBalance: afterBalances.heldBalance.toDecimalString(),
          },
          reason: auditMeta.reason,
        },
        manager,
      );
    }

    return {
      walletId: wallet.id,
      accountId: wallet.accountId,
      currency: wallet.currency,
      availableBalance: afterBalances.availableBalance,
      heldBalance: afterBalances.heldBalance,
    };
  }
}
