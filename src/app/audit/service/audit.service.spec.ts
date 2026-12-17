import type { EntityManager } from 'typeorm';

import type { AuditLogEntity } from '../model/audit-log.entity';
import type { AuditLogRepository } from '../repository/audit-log.repository';
import { AuditService } from './audit.service';

describe('AuditService', () => {
  let service: AuditService;
  let repository: {
    insert: jest.Mock;
    findLogs: jest.Mock;
  };

  beforeEach(() => {
    repository = {
      insert: jest.fn().mockResolvedValue({ id: 'audit-1' }),
      findLogs: jest.fn().mockResolvedValue([]),
    };
    service = new AuditService(repository as unknown as AuditLogRepository);
  });

  it('records an audit entry using the caller EntityManager when provided', async () => {
    const fakeManager = {
      getRepository: jest.fn(),
    } as unknown as EntityManager;

    await service.record(
      {
        actorId: 'acc-1',
        actorType: 'CUSTOMER',
        action: 'HOLD_FUNDS',
        entityType: 'LEDGER_ENTRY',
        entityId: 'led-1',
        before: { availableBalance: '500.00' },
        after: { availableBalance: '147.50' },
        reason: 'Payment hold for PAY-1001',
      },
      fakeManager,
    );

    expect(repository.insert).toHaveBeenCalledTimes(1);
    expect(repository.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'acc-1',
        action: 'HOLD_FUNDS',
        entityId: 'led-1',
      }),
      fakeManager,
    );
  });

  it('ignores non-EntityManager transaction contexts and persists with default repository', async () => {
    await service.record(
      {
        actorId: 'admin-1',
        actorType: 'ADMIN',
        action: 'VERIFY_ACCOUNT',
        entityType: 'ACCOUNT',
        entityId: 'acc-1',
        reason: 'KYC approved',
      },
      { notAManager: true },
    );

    expect(repository.insert).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'VERIFY_ACCOUNT' }),
      undefined,
    );
  });

  it('rejects audit entries missing required fields', async () => {
    await expect(
      service.record({
        actorId: '',
        actorType: 'SYSTEM',
        action: 'HOLD_FUNDS',
        entityType: 'LEDGER_ENTRY',
        entityId: 'led-1',
        reason: 'Hold',
      }),
    ).rejects.toThrow('Audit actorId is required');

    await expect(
      service.record({
        actorId: 'SYSTEM',
        actorType: 'SYSTEM',
        action: '   ',
        entityType: 'LEDGER_ENTRY',
        entityId: 'led-1',
        reason: 'Hold',
      }),
    ).rejects.toThrow('Audit action is required');

    await expect(
      service.record({
        actorId: 'SYSTEM',
        actorType: 'SYSTEM',
        action: 'HOLD_FUNDS',
        entityType: '',
        entityId: 'led-1',
        reason: 'Hold',
      }),
    ).rejects.toThrow('Audit entityType and entityId are required');

    await expect(
      service.record({
        actorId: 'SYSTEM',
        actorType: 'SYSTEM',
        action: 'HOLD_FUNDS',
        entityType: 'LEDGER_ENTRY',
        entityId: 'led-1',
        reason: '   ',
      }),
    ).rejects.toThrow('Audit reason is required');
  });

  it('delegates listLogs to the repository', async () => {
    const sample = [{ id: 'a-1' } as AuditLogEntity];
    repository.findLogs.mockResolvedValueOnce(sample);

    const result = await service.listLogs({
      entityType: 'LEDGER_ENTRY',
      limit: 10,
    });

    expect(result).toEqual(sample);
    expect(repository.findLogs).toHaveBeenCalledWith({
      entityType: 'LEDGER_ENTRY',
      limit: 10,
    });
  });
});
