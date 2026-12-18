import type { ConfigService } from '@nestjs/config';
import type { DataSource, EntityManager } from 'typeorm';

import type { PayLinkConfig } from '../../src/lib/config/app.config';
import { TypeOrmTransactionRunner } from '../../src/lib/db/transaction-runner';
import { Money } from '../../src/lib/utils/money';
import type {
  AuditPort,
  AuditRecordInput,
} from '../../src/app/audit/interface/audit.port';
import type { LedgerPosting } from '../../src/app/accounts-wallet/domain/ledger/ledger-calculator';
import { TopUpMethod } from '../../src/app/accounts-wallet/enum/ledger.enum';
import type { LedgerEntryEntity } from '../../src/app/accounts-wallet/model/ledger-entry.entity';
import type { WalletEntity } from '../../src/app/accounts-wallet/model/wallet.entity';
import type { LedgerEntryRepository } from '../../src/app/accounts-wallet/repository/ledger-entry.repository';
import type { WalletRepository } from '../../src/app/accounts-wallet/repository/wallet.repository';
import { WalletService } from '../../src/app/accounts-wallet/service/wallet.service';

describe('NFR-5 Audit Consistency: 100% of ledger movements audited in the same transaction', () => {
  let entrySeq: number;
  let wallets: Map<string, WalletEntity>;
  let ledger: LedgerEntryEntity[];
  let audits: AuditRecordInput[];
  let shouldFailAudit: boolean;
  let service: WalletService;

  beforeEach(() => {
    entrySeq = 0;
    shouldFailAudit = false;
    wallets = new Map([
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
    ledger = [];
    audits = [];

    const dataSource = {
      transaction: async <T>(
        cb: (manager: EntityManager) => Promise<T>,
      ): Promise<T> => {
        const walletsSnapshot = new Map(
          Array.from(wallets.entries()).map(([k, v]) => [k, { ...v }]),
        );
        const ledgerSnapshot = [...ledger];
        const auditsSnapshot = [...audits];
        const manager = { getRepository: jest.fn() } as unknown as EntityManager;

        try {
          return await cb(manager);
        } catch (error) {
          wallets = walletsSnapshot;
          ledger = ledgerSnapshot;
          audits = auditsSnapshot;
          throw error;
        }
      },
    } as unknown as DataSource;

    const walletRepository = {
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
        ledger.filter((e) => e.walletId === walletId),
    } as unknown as LedgerEntryRepository;

    const auditPort: AuditPort = {
      record: async (entry: AuditRecordInput) => {
        if (shouldFailAudit) {
          throw new Error('Simulated audit_logs write failure');
        }
        audits.push(entry);
      },
    };

    const configService = {
      get: jest.fn().mockReturnValue({ agentCommissionRate: '0.40' }),
    } as unknown as ConfigService<PayLinkConfig, true>;

    service = new WalletService(
      new TypeOrmTransactionRunner(dataSource),
      walletRepository,
      ledgerEntryRepository,
      configService,
      auditPort,
    );
  });

  it('produces 0 unaudited ledger entries across top-up, hold, release, finalize, and credit', async () => {
    await service.topUpWallet('acc-1', {
      amount: '500.00',
      method: TopUpMethod.SIMULATED_CARD,
    });
    await service.holdFunds(
      'wal-1',
      Money.fromDecimalString('100.00'),
      'PAY-A1',
      'acc-1',
    );
    await service.releaseHold(
      'wal-1',
      Money.fromDecimalString('100.00'),
      'PAY-A1',
      'SYSTEM',
      'Biller refused',
    );
    await service.holdFunds(
      'wal-1',
      Money.fromDecimalString('202.50'),
      'PAY-A2',
      'acc-1',
    );
    await service.finalizeCharge(
      'wal-1',
      Money.fromDecimalString('200.00'),
      Money.fromDecimalString('2.50'),
      null,
      'PAY-A2',
    );
    await service.credit(
      'wal-1',
      Money.fromDecimalString('25.00'),
      'REF-A3',
      'support-1',
      'Approved refund',
    );

    const auditedLedgerIds = new Set(
      audits
        .filter((a) => a.entityType === 'LEDGER_ENTRY')
        .map((a) => a.entityId),
    );
    const unauditedLedgerEntries = ledger.filter(
      (entry) => !auditedLedgerIds.has(entry.id),
    );

    expect(ledger.length).toBeGreaterThan(0);
    expect(unauditedLedgerEntries).toHaveLength(0);
  });

  it('rolls back the ledger movement completely when writing the audit record fails (US-32 AC3)', async () => {
    await service.topUpWallet('acc-1', {
      amount: '300.00',
      method: TopUpMethod.SIMULATED_CARD,
    });

    const ledgerCountBefore = ledger.length;
    shouldFailAudit = true;

    await expect(
      service.holdFunds(
        'wal-1',
        Money.fromDecimalString('150.00'),
        'PAY-ROLLBACK',
        'acc-1',
      ),
    ).rejects.toThrow('Simulated audit_logs write failure');

    expect(ledger).toHaveLength(ledgerCountBefore);
    const balances = await service.getBalances('acc-1');
    expect(balances.availableBalance.toDecimalString()).toBe('300.00');
    expect(balances.heldBalance.toDecimalString()).toBe('0.00');
  });
});
