import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { DataSource, EntityManager } from 'typeorm';

import type { PayLinkConfig } from '../../../lib/config/app.config';
import { TypeOrmTransactionRunner } from '../../../lib/db/transaction-runner';
import { Money } from '../../../lib/utils/money';
import type { AuditPort } from '../../audit/interface/audit.port';
import type { LedgerPosting } from '../domain/ledger/ledger-calculator';
import {
  LedgerBalanceType,
  LedgerEntryType,
  TopUpMethod,
} from '../enum/ledger.enum';
import type { LedgerEntryEntity } from '../model/ledger-entry.entity';
import type { WalletEntity } from '../model/wallet.entity';
import type { LedgerEntryRepository } from '../repository/ledger-entry.repository';
import type { WalletRepository } from '../repository/wallet.repository';
import { WalletService } from './wallet.service';

describe('WalletService', () => {
  let service: WalletService;
  let wallets: Map<string, WalletEntity>;
  let ledger: LedgerEntryEntity[];
  let audits: Array<{ entry: unknown; manager: unknown }>;
  let entrySeq: number;

  let walletRepository: WalletRepository;
  let ledgerEntryRepository: LedgerEntryRepository;
  let auditPort: AuditPort;
  let dataSource: DataSource;
  let transaction: TypeOrmTransactionRunner;
  let configService: ConfigService<PayLinkConfig, true>;

  beforeEach(() => {
    entrySeq = 0;
    wallets = new Map();
    ledger = [];
    audits = [];

    wallets.set('wal-customer', {
      id: 'wal-customer',
      accountId: 'acc-customer',
      currency: 'EGP',
      availableBalance: '0.00',
      heldBalance: '0.00',
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    wallets.set('wal-agent', {
      id: 'wal-agent',
      accountId: 'acc-agent',
      currency: 'EGP',
      availableBalance: '0.00',
      heldBalance: '0.00',
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const fakeManager = {
      getRepository: jest.fn(),
    } as unknown as EntityManager;

    dataSource = {
      transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) =>
        cb(fakeManager),
      ),
    } as unknown as DataSource;

    walletRepository = {
      findById: jest.fn(async (id: string) => wallets.get(id) ?? null),
      findByAccountId: jest.fn(
        async (accountId: string) =>
          Array.from(wallets.values()).find((w) => w.accountId === accountId) ??
          null,
      ),
      findByIdForUpdate: jest.fn(async (id: string) => wallets.get(id) ?? null),
      findByAccountIdForUpdate: jest.fn(
        async (accountId: string) =>
          Array.from(wallets.values()).find((w) => w.accountId === accountId) ??
          null,
      ),
      save: jest.fn(async (wallet: WalletEntity) => {
        wallet.version += 1;
        wallets.set(wallet.id, wallet);
        return wallet;
      }),
    } as unknown as WalletRepository;

    ledgerEntryRepository = {
      appendEntries: jest.fn(
        async (walletId: string, postings: ReadonlyArray<LedgerPosting>) => {
          const created = postings.map((p) => {
            entrySeq += 1;
            return {
              id: `led-${entrySeq}`,
              walletId,
              entryType: p.entryType,
              balanceType: p.balanceType,
              amount: p.amount.toDecimalString(),
              referenceId: p.referenceId,
              description: p.description,
              createdAt: new Date(),
            } as LedgerEntryEntity;
          });
          ledger.push(...created);
          return created;
        },
      ),
      findByWalletId: jest.fn(async (walletId: string) =>
        ledger.filter((e) => e.walletId === walletId),
      ),
    } as unknown as LedgerEntryRepository;

    auditPort = {
      record: jest.fn(async (entry: unknown, manager?: unknown) => {
        audits.push({ entry, manager });
      }),
    } as unknown as AuditPort;

    configService = {
      get: jest.fn().mockReturnValue({
        agentCommissionRate: '0.40',
      }),
    } as unknown as ConfigService<PayLinkConfig, true>;

    transaction = new TypeOrmTransactionRunner(dataSource);
    service = new WalletService(
      transaction,
      walletRepository,
      ledgerEntryRepository,
      configService,
      auditPort,
    );
  });

  it('tops up with simulated card and agent cash, and leaves balance unchanged when unconfirmed', async () => {
    const cardResult = await service.topUpWallet('acc-customer', {
      amount: '100.25',
      method: TopUpMethod.SIMULATED_CARD,
      reference: 'TOPUP-CARD-1',
    });
    expect(cardResult.status).toBe('COMPLETED');
    expect(cardResult.balances.availableBalance.toDecimalString()).toBe(
      '100.25',
    );

    const declined = await service.topUpWallet('acc-customer', {
      amount: '50.00',
      method: TopUpMethod.SIMULATED_CARD,
      confirmed: false,
    });
    expect(declined.status).toBe('REJECTED');
    expect(declined.balances.availableBalance.toDecimalString()).toBe('100.25');

    const cashResult = await service.topUpWallet('acc-customer', {
      amount: '200.00',
      method: TopUpMethod.AGENT_CASH,
      actorId: 'acc-agent',
    });
    expect(cashResult.status).toBe('COMPLETED');
    expect(cashResult.balances.availableBalance.toDecimalString()).toBe(
      '300.25',
    );
    expect(cashResult.balances.heldBalance.toDecimalString()).toBe('0.00');
  });

  it("joins the caller's transaction instead of taking a second connection", async () => {
    await service.topUpWallet('acc-customer', {
      amount: '1000.00',
      method: TopUpMethod.SIMULATED_CARD,
    });
    const openTransaction = jest.spyOn(dataSource, 'transaction');
    openTransaction.mockClear();
    const amount = Money.fromDecimalString('100.00');
    const noFee = Money.fromDecimalString('0.00');

    await transaction.run(async () => {
      await service.holdFunds('wal-customer', amount, 'PAY-1', 'acc-customer');
      await service.finalizeCharge('wal-customer', amount, noFee, null, 'PAY-1');
      await service.holdFunds('wal-customer', amount, 'PAY-2', 'acc-customer');
      await service.releaseHold('wal-customer', amount, 'PAY-2', 'SYSTEM', 'Refused');
      await service.credit('wal-customer', amount, 'PAY-1', 'SYSTEM', 'Refund');
    });

    // Every extra call would take another pool connection while the first is held.
    expect(openTransaction).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid top-up amounts or methods', async () => {
    await expect(
      service.topUpWallet('acc-customer', {
        amount: '10.999',
        method: TopUpMethod.SIMULATED_CARD,
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.topUpWallet('acc-customer', {
        amount: '0.00',
        method: TopUpMethod.SIMULATED_CARD,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('executes hold -> finalizeCharge -> credits 40% agent commission with full audit trail', async () => {
    await service.topUpWallet('acc-customer', {
      amount: '500.00',
      method: TopUpMethod.SIMULATED_CARD,
    });

    await service.holdFunds(
      'wal-customer',
      Money.fromDecimalString('352.50'),
      'PAY-1001',
      'acc-customer',
    );

    let balances = await service.getBalances('acc-customer');
    expect(balances.availableBalance.toDecimalString()).toBe('147.50');
    expect(balances.heldBalance.toDecimalString()).toBe('352.50');

    await service.finalizeCharge(
      'wal-customer',
      Money.fromDecimalString('350.00'),
      Money.fromDecimalString('2.50'),
      'acc-agent',
      'PAY-1001',
    );

    balances = await service.getBalances('acc-customer');
    expect(balances.availableBalance.toDecimalString()).toBe('147.50');
    expect(balances.heldBalance.toDecimalString()).toBe('0.00');

    const agentBalances = await service.getBalances('acc-agent');
    expect(agentBalances.availableBalance.toDecimalString()).toBe('1.00');

    // Every single ledger entry produced a matching audit record
    expect(audits).toHaveLength(ledger.length);
  });

  it('executes hold -> releaseHold returning exact funds to available balance', async () => {
    await service.topUpWallet('acc-customer', {
      amount: '400.00',
      method: TopUpMethod.AGENT_CASH,
    });
    await service.holdFunds(
      'wal-customer',
      Money.fromDecimalString('352.50'),
      'PAY-1002',
      'acc-customer',
    );
    await service.releaseHold(
      'wal-customer',
      Money.fromDecimalString('352.50'),
      'PAY-1002',
      'SYSTEM',
      'AquaCo refused payment',
    );

    const balances = await service.getBalances('acc-customer');
    expect(balances.availableBalance.toDecimalString()).toBe('400.00');
    expect(balances.heldBalance.toDecimalString()).toBe('0.00');

    const history = await service.getTransactions('acc-customer');
    expect(history).toHaveLength(5);
    expect(history[4].entryType).toBe(LedgerEntryType.RELEASE_HOLD);
    expect(history[4].balanceType).toBe(LedgerBalanceType.AVAILABLE);
  });

  it('credits a wallet for refunds and throws NotFoundException for unknown wallet', async () => {
    await service.credit(
      'wal-customer',
      Money.fromDecimalString('75.00'),
      'REFUND-1',
      'support-1',
      'Approved refund',
    );

    const balances = await service.getBalances('acc-customer');
    expect(balances.availableBalance.toDecimalString()).toBe('75.00');

    await expect(service.getBalances('missing-acc')).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.holdFunds(
        'missing-wal',
        Money.fromDecimalString('10.00'),
        'PAY-X',
        'acc-customer',
      ),
    ).rejects.toThrow(NotFoundException);
  });
});
