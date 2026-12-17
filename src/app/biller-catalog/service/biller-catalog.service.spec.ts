import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';

import type { AuditPort } from '../../audit/interface/audit.port';
import {
  BillerProtocol,
  BillerServiceType,
  BillerStatus,
} from '../enum/biller-catalog.enum';
import type { BillerServiceEntity } from '../model/biller-service.entity';
import type { BillerEntity } from '../model/biller.entity';
import type { BillerServiceRepository } from '../repository/biller-service.repository';
import type { BillerRepository } from '../repository/biller.repository';
import { BillerCatalogService } from './biller-catalog.service';

describe('BillerCatalogService', () => {
  let service: BillerCatalogService;
  let fakeManager: EntityManager;
  let dataSource: { transaction: jest.Mock };
  let billerRepository: {
    findAll: jest.Mock;
    findById: jest.Mock;
    findByCode: jest.Mock;
    createAndSave: jest.Mock;
    save: jest.Mock;
  };
  let billerServiceRepository: {
    findByBillerId: jest.Mock;
    createMany: jest.Mock;
  };
  let auditPort: { record: jest.Mock };

  beforeEach(() => {
    fakeManager = { getRepository: jest.fn() } as unknown as EntityManager;
    dataSource = {
      transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) =>
        cb(fakeManager),
      ),
    };
    billerRepository = {
      findAll: jest.fn().mockResolvedValue([]),
      findById: jest.fn(),
      findByCode: jest.fn().mockResolvedValue(null),
      createAndSave: jest.fn(),
      save: jest.fn(async (entity: BillerEntity) => entity),
    };
    billerServiceRepository = {
      findByBillerId: jest.fn().mockResolvedValue([]),
      createMany: jest.fn().mockResolvedValue([]),
    };
    auditPort = {
      record: jest.fn().mockResolvedValue(undefined),
    };

    service = new BillerCatalogService(
      dataSource as unknown as DataSource,
      billerRepository as unknown as BillerRepository,
      billerServiceRepository as unknown as BillerServiceRepository,
      auditPort as unknown as AuditPort,
    );
  });

  it('creates a biller with services and writes an audit record in the same transaction', async () => {
    const createdBiller = {
      id: 'b-1',
      name: 'ElectroCo',
      code: 'electroco',
      protocol: BillerProtocol.REST_JSON,
      status: BillerStatus.ACTIVE,
      timeoutSeconds: 10,
      isEnabled: true,
    } as BillerEntity;
    const createdServices = [
      {
        id: 's-1',
        billerId: 'b-1',
        serviceName: 'Electricity Bill',
        serviceType: BillerServiceType.ELECTRICITY,
        minAmount: '5.00',
        maxAmount: '10000.00',
        requiredFields: ['meterNumber'],
        isEnabled: true,
      } as BillerServiceEntity,
    ];

    billerRepository.createAndSave.mockResolvedValue(createdBiller);
    billerServiceRepository.createMany.mockResolvedValue(createdServices);

    const result = await service.createBiller({
      name: 'ElectroCo',
      code: 'ElectroCo',
      protocol: BillerProtocol.REST_JSON,
      services: [
        {
          serviceName: 'Electricity Bill',
          serviceType: BillerServiceType.ELECTRICITY,
          requiredFields: ['meterNumber'],
        },
      ],
      actorId: 'admin-1',
      reason: 'Initial catalog setup',
    });

    expect(result.biller.code).toBe('electroco');
    expect(result.services).toHaveLength(1);
    expect(auditPort.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'admin-1',
        actorType: 'ADMIN',
        action: 'CREATE_BILLER',
        entityId: 'b-1',
      }),
      fakeManager,
    );
  });

  it('rejects duplicate code, invalid amounts, or missing reason on create', async () => {
    await expect(
      service.createBiller({
        name: 'ElectroCo',
        code: 'electroco',
        protocol: BillerProtocol.REST_JSON,
        actorId: 'admin-1',
        reason: '',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.createBiller({
        name: 'ElectroCo',
        code: 'electroco',
        protocol: BillerProtocol.REST_JSON,
        services: [
          {
            serviceName: 'Bad',
            serviceType: BillerServiceType.ELECTRICITY,
            minAmount: '500.00',
            maxAmount: '100.00',
            requiredFields: ['meterNumber'],
          },
        ],
        actorId: 'admin-1',
        reason: 'Test',
      }),
    ).rejects.toThrow(BadRequestException);

    billerRepository.findByCode.mockResolvedValue({ id: 'existing' });
    await expect(
      service.createBiller({
        name: 'ElectroCo',
        code: 'electroco',
        protocol: BillerProtocol.REST_JSON,
        actorId: 'admin-1',
        reason: 'Duplicate',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('disables a biller idempotently and audits before/after states', async () => {
    const existing = {
      id: 'b-1',
      name: 'AquaCo',
      code: 'aquaco',
      protocol: BillerProtocol.SOAP_XML,
      status: BillerStatus.ACTIVE,
      timeoutSeconds: 10,
      isEnabled: true,
    } as BillerEntity;
    billerRepository.findById.mockResolvedValue(existing);

    const disabled = await service.updateBiller('b-1', {
      isEnabled: false,
      actorId: 'admin-1',
      reason: 'Scheduled outage',
    });

    expect(disabled.isEnabled).toBe(false);
    expect(disabled.status).toBe(BillerStatus.DISABLED);
    expect(auditPort.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DISABLE_BILLER',
        before: expect.objectContaining({ isEnabled: true }),
        after: expect.objectContaining({ isEnabled: false }),
      }),
      fakeManager,
    );
  });

  it('lists billers and services, throwing NotFoundException for unknown biller', async () => {
    expect(await service.listBillers()).toEqual([]);

    billerRepository.findById.mockResolvedValue(null);
    await expect(service.listServicesForBiller('missing')).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      service.updateBiller('missing', {
        name: 'X',
        actorId: 'admin-1',
        reason: 'Rename',
      }),
    ).rejects.toThrow(NotFoundException);
  });
});
