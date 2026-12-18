import type { ConfigService } from '@nestjs/config';
import type { DataSource, EntityManager } from 'typeorm';

import type { PayLinkConfig } from '../../src/lib/config/app.config';
import { TypeOrmTransactionRunner } from '../../src/lib/db/transaction-runner';
import { DomainError } from '../../src/lib/error/domain.error';
import { Money } from '../../src/lib/utils/money';
import type { AuditPort, AuditRecordInput } from '../../src/app/audit/interface/audit.port';
import {
  computeBalancesFromLedger,
  type LedgerPosting,
} from '../../src/app/accounts-wallet/domain/ledger/ledger-calculator';
import { TopUpMethod } from '../../src/app/accounts-wallet/enum/ledger.enum';
import type { LedgerEntryEntity } from '../../src/app/accounts-wallet/model/ledger-entry.entity';
import type { WalletEntity } from '../../src/app/accounts-wallet/model/wallet.entity';
import type { LedgerEntryRepository } from '../../src/app/accounts-wallet/repository/ledger-entry.repository';
import type { WalletRepository } from '../../src/app/accounts-wallet/repository/wallet.repository';
import { WalletService } from '../../src/app/accounts-wallet/service/wallet.service';

/**
 * In-memory transactional store simulating PostgreSQL row-level locking
 * (SELECT ... FOR UPDATE) and atomic rollback semantics so Hard Case 4 runs
 * deterministically in CI without external infrastructure.
 */
function createTransactionalWalletHarness(initialAvailableEgp: string) {
  let entrySeq = 0;
  let wallets = new Map<string, WalletEntity>([
    [
      'wal-1',
      {
        id: 'wal-1',
        accountId: 'acc-1',
        currency: 'EGP',
        availableBalance: '0.00',
        heldBalance: '0.00',
        version: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  ]);
  let ledger: LedgerEntryEntity[] = [];
  let audits: AuditRecordInput[] = [];

  // Per-wallet async mutex mimicking PostgreSQL pessimistic_write row lock
  let lockChain: Promise<void> = Promise.resolve();

  const dataSource = {
    transaction: async <T>(
      runInTransaction: (manager: EntityManager) => Promise<T>,
    ): Promise<T> => {
      const previous = lockChain;
      let releaseLock!: () => void;
      lockChain = new Promise<void>((resolve) => {
        releaseLock = resolve;
      });

      await previous;

      // Snapshot for atomic rollback if any step inside the transaction throws
      const walletsSnapshot = new Map(
        Array.from(wallets.entries()).map(([k, v]) => [k, { ...v }]),
      );
      const ledgerSnapshot = [...ledger];
      const auditsSnapshot = [...audits];

      const manager = { getRepository: jest.fn() } as unknown as EntityManager;

      try {
        // Yield once so concurrent callers truly overlap before commit
        await new Promise((resolve) => setTimeout(resolve, 5));
        return await runInTransaction(manager);
      } catch (error) {
        wallets = walletsSnapshot;
        ledger = ledgerSnapshot;
        audits = auditsSnapshot;
        throw error;
      } finally {
        releaseLock();
      }
    },
  } as unknown as DataSource;

  const walletRepository = {
    findById: async (id: string) => wallets.get(id) ?? null,
    findByAccountId: async (accountId: string) =>
      Array.from(wallets.values()).find((w) => w.accountId === accountId) ??
      null,
    findByIdForUpdate: async (id: string) => {
      const w = wallets.get(id);
      return w ? { ...w } : null;
    },
    findByAccountIdForUpdate: async (accountId: string) => {
      const w = Array.from(wallets.values()).find(
        (item) => item.accountId === accountId,
      );
      return w ? { ...w } : null;
    },
    save: async (wallet: WalletEntity) => {
      wallet.version += 1;
      wallets.set(wallet.id, { ...wallet });
      return wallet;
    },
  } as unknown as WalletRepository;

  const ledgerEntryRepository = {
    appendEntries: async (
      walletId: string,
      postings: ReadonlyArray<LedgerPosting>,
    ) => {
      const created = postings.map((posting) => {
        entrySeq += 1;
        return {
          id: `led-${entrySeq}`,
          walletId,
          entryType: posting.entryType,
          balanceType: posting.balanceType,
          amount: posting.amount.toDecimalString(),
          referenceId: posting.referenceId,
          description: posting.description,
          createdAt: new Date(),
        } as LedgerEntryEntity;
      });
      ledger.push(...created);
      return created;
    },
    findByWalletId: async (walletId: string) =>
      ledger.filter((entry) => entry.walletId === walletId),
  } as unknown as LedgerEntryRepository;

  const auditPort: AuditPort = {
    record: async (entry: AuditRecordInput) => {
      audits.push(entry);
    },
  };

  const configService = {
    get: jest.fn().mockReturnValue({ agentCommissionRate: '0.40' }),
  } as unknown as ConfigService<PayLinkConfig, true>;

  const service = new WalletService(
    new TypeOrmTransactionRunner(dataSource),
    walletRepository,
    ledgerEntryRepository,
    configService,
    auditPort,
  );

  return {
    service,
    init: () =>
      service.topUpWallet('acc-1', {
        amount: initialAvailableEgp,
        method: TopUpMethod.SIMULATED_CARD,
        reference: 'TOPUP-INIT',
      }),
    getLedger: () => [...ledger],
    getAudits: () => [...audits],
  };
}

describe('Hard Case 4: Concurrent payments on the same wallet', () => {
  it('allows exactly one hold and rejects the second with INSUFFICIENT_FUNDS without negative balance', async () => {
    const harness = createTransactionalWalletHarness('400.00');
    await harness.init();

    const [first, second] = await Promise.allSettled([
      harness.service.holdFunds(
        'wal-1',
        Money.fromDecimalString('352.50'),
        'PAY-CONC-1',
        'acc-1',
      ),
      harness.service.holdFunds(
        'wal-1',
        Money.fromDecimalString('352.50'),
        'PAY-CONC-2',
        'acc-1',
      ),
    ]);

    const fulfilled = [first, second].filter((r) => r.status === 'fulfilled');
    const rejected = [first, second].filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(DomainError);
    expect((rejected[0].reason as DomainError).code).toBe('INSUFFICIENT_FUNDS');

    const balances = await harness.service.getBalances('acc-1');
    expect(balances.availableBalance.isNegative()).toBe(false);
    expect(balances.availableBalance.toDecimalString()).toBe('47.50');
    expect(balances.heldBalance.toDecimalString()).toBe('352.50');

    // Available + held equals exact sum of ledger entries (400.00 EGP)
    const ledgerComputed = computeBalancesFromLedger(
      harness.getLedger().map((e) => ({
        balanceType: e.balanceType,
        amount: Money.fromDecimalString(e.amount),
      })),
    );
    expect(
      ledgerComputed.availableBalance
        .add(ledgerComputed.heldBalance)
        .toDecimalString(),
    ).toBe('400.00');
  });

  it('prevents negative balance under 10 concurrent holds where funds cover only 3', async () => {
    const harness = createTransactionalWalletHarness('300.00');
    await harness.init();

    const attempts = Array.from({ length: 10 }, (_, idx) =>
      harness.service.holdFunds(
        'wal-1',
        Money.fromDecimalString('100.00'),
        `PAY-BURST-${idx + 1}`,
        'acc-1',
      ),
    );

    const results = await Promise.allSettled(attempts);
    const succeeded = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');

    expect(succeeded).toHaveLength(3);
    expect(failed).toHaveLength(7);

    const balances = await harness.service.getBalances('acc-1');
    expect(balances.availableBalance.toDecimalString()).toBe('0.00');
    expect(balances.heldBalance.toDecimalString()).toBe('300.00');
    expect(balances.availableBalance.isNegative()).toBe(false);
  });
});
