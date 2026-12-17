import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { DataSource, EntityManager } from 'typeorm';

import type { PayLinkConfig } from '../../../lib/config/app.config';
import type { AuditPort } from '../../audit/interface/audit.port';
import {
  AccountStatus,
  AccountType,
  VerificationLevel,
} from '../enum/account.enum';
import type { AccountEntity } from '../model/account.entity';
import type { WalletEntity } from '../model/wallet.entity';
import type { AccountRepository } from '../repository/account.repository';
import type { WalletRepository } from '../repository/wallet.repository';
import { AccountsService } from './accounts.service';

describe('AccountsService', () => {
  let service: AccountsService;
  let fakeManager: EntityManager;
  let dataSource: { transaction: jest.Mock };
  let accountRepository: {
    findByEmail: jest.Mock;
    findById: jest.Mock;
    createAndSave: jest.Mock;
    save: jest.Mock;
  };
  let walletRepository: { createForAccount: jest.Mock };
  let configService: { get: jest.Mock };
  let auditPort: { record: jest.Mock };

  beforeEach(() => {
    fakeManager = { getRepository: jest.fn() } as unknown as EntityManager;
    dataSource = {
      transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) =>
        cb(fakeManager),
      ),
    };
    accountRepository = {
      findByEmail: jest.fn().mockResolvedValue(null),
      findById: jest.fn(),
      createAndSave: jest.fn(),
      save: jest.fn(),
    };
    walletRepository = {
      createForAccount: jest.fn(),
    };
    configService = {
      get: jest.fn().mockReturnValue({
        basicDailyLimitEgp: '5000.00',
        verifiedDailyLimitEgp: '30000.00',
      }),
    };
    auditPort = {
      record: jest.fn().mockResolvedValue(undefined),
    };

    service = new AccountsService(
      dataSource as unknown as DataSource,
      accountRepository as unknown as AccountRepository,
      walletRepository as unknown as WalletRepository,
      configService as unknown as ConfigService<PayLinkConfig, true>,
      auditPort as unknown as AuditPort,
    );
  });

  it('registers a customer with BASIC level, 5000.00 daily limit, EGP wallet, and audit record', async () => {
    const createdAccount = {
      id: 'acc-1',
      customerId: 'CUS-12345678',
      fullName: 'Sara Ahmed',
      email: 'sara@example.com',
      phone: '+201001234567',
      locale: 'en',
      accountType: AccountType.CUSTOMER,
      verificationLevel: VerificationLevel.BASIC,
      status: AccountStatus.ACTIVE,
      dailyLimit: '5000.00',
      blockedUntil: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as AccountEntity;
    const createdWallet = {
      id: 'wal-1',
      accountId: 'acc-1',
      currency: 'EGP',
      availableBalance: '0.00',
      heldBalance: '0.00',
    } as WalletEntity;

    accountRepository.createAndSave.mockResolvedValue(createdAccount);
    walletRepository.createForAccount.mockResolvedValue(createdWallet);

    const result = await service.registerAccount({
      fullName: 'Sara Ahmed',
      email: 'Sara@Example.com',
      phone: '+201001234567',
    });

    expect(result.account.verificationLevel).toBe(VerificationLevel.BASIC);
    expect(result.account.dailyLimit).toBe('5000.00');
    expect(result.wallet.id).toBe('wal-1');
    expect(auditPort.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'REGISTER_ACCOUNT',
        entityId: 'acc-1',
      }),
      fakeManager,
    );
  });

  it('rejects registration with missing fields or duplicate email', async () => {
    await expect(
      service.registerAccount({ fullName: '', email: 'a@b.com', phone: '123' }),
    ).rejects.toThrow(BadRequestException);

    accountRepository.findByEmail.mockResolvedValue({ id: 'existing' });
    await expect(
      service.registerAccount({
        fullName: 'Sara',
        email: 'sara@example.com',
        phone: '+201001234567',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('upgrades account to VERIFIED with 30000.00 EGP limit only when approved', async () => {
    const basicAccount = {
      id: 'acc-1',
      verificationLevel: VerificationLevel.BASIC,
      dailyLimit: '5000.00',
    } as AccountEntity;
    accountRepository.findById.mockResolvedValue(basicAccount);
    accountRepository.save.mockImplementation(
      async (entity: AccountEntity) => entity,
    );

    const rejected = await service.verifyAccount('acc-1', {
      approved: false,
      actorId: 'admin-1',
      reason: 'Missing ID photo',
    });
    expect(rejected.verificationLevel).toBe(VerificationLevel.BASIC);
    expect(rejected.dailyLimit).toBe('5000.00');
    expect(auditPort.record).not.toHaveBeenCalled();

    const approved = await service.verifyAccount('acc-1', {
      approved: true,
      actorId: 'admin-1',
      reason: 'KYC approved',
    });
    expect(approved.verificationLevel).toBe(VerificationLevel.VERIFIED);
    expect(approved.dailyLimit).toBe('30000.00');
    expect(auditPort.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'VERIFY_ACCOUNT',
        entityId: 'acc-1',
      }),
      fakeManager,
    );
  });

  it('throws NotFoundException when looking up or verifying a missing account', async () => {
    accountRepository.findById.mockResolvedValue(null);

    await expect(service.getAccountById('missing')).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.verifyAccount('missing', {
        approved: true,
        actorId: 'admin-1',
        reason: 'check',
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
