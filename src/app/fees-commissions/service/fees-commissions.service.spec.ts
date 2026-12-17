import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { DataSource, EntityManager } from 'typeorm';

import type { PayLinkConfig } from '../../../lib/config/app.config';
import { Money } from '../../../lib/utils/money';
import type { AuditPort } from '../../audit/interface/audit.port';
import { CommissionStatus, FeeModel } from '../enum/fee.enum';
import type { CommissionEntity } from '../model/commission.entity';
import type { FeeConfigurationEntity } from '../model/fee-configuration.entity';
import type { CommissionRepository } from '../repository/commission.repository';
import type { FeeConfigurationRepository } from '../repository/fee-configuration.repository';
import { FeesCommissionsService } from './fees-commissions.service';

describe('FeesCommissionsService', () => {
  let service: FeesCommissionsService;
  let fakeManager: EntityManager;
  let dataSource: { transaction: jest.Mock };
  let feeConfigRepository: {
    findAll: jest.Mock;
    findByServiceType: jest.Mock;
    save: jest.Mock;
  };
  let commissionRepository: { createAndSave: jest.Mock };
  let configService: { get: jest.Mock };
  let auditPort: { record: jest.Mock };

  beforeEach(() => {
    fakeManager = { getRepository: jest.fn() } as unknown as EntityManager;
    dataSource = {
      transaction: jest.fn(async (cb: (m: EntityManager) => Promise<unknown>) =>
        cb(fakeManager),
      ),
    };
    feeConfigRepository = {
      findAll: jest.fn().mockResolvedValue([]),
      findByServiceType: jest.fn().mockResolvedValue(null),
      save: jest.fn(async (data: Partial<FeeConfigurationEntity>) => ({
        id: data.id ?? 'cfg-1',
        ...data,
      })),
    };
    commissionRepository = {
      createAndSave: jest.fn(async (data: Partial<CommissionEntity>) => ({
        id: 'com-1',
        ...data,
      })),
    };
    configService = {
      get: jest.fn().mockReturnValue({
        utilityFixedFeeEgp: '2.50',
        mobilePercentageRate: '0.015',
        mobileMinimumFeeEgp: '1.00',
        internetTierThresholdEgp: '200.00',
        internetTierLowFeeEgp: '2.00',
        internetTierHighFeeEgp: '4.00',
        agentCommissionRate: '0.40',
      }),
    };
    auditPort = {
      record: jest.fn().mockResolvedValue(undefined),
    };

    service = new FeesCommissionsService(
      dataSource as unknown as DataSource,
      feeConfigRepository as unknown as FeeConfigurationRepository,
      commissionRepository as unknown as CommissionRepository,
      configService as unknown as ConfigService<PayLinkConfig, true>,
      auditPort as unknown as AuditPort,
    );
  });

  it('uses configured defaults when DB fee_configurations has no override row', async () => {
    const elec = await service.calculateFee(
      'b-elec',
      'ELECTRICITY',
      Money.fromDecimalString('350.00'),
      new Date('2026-12-17T00:00:00Z'),
    );
    const mobile = await service.calculateFee(
      'b-mob',
      'MOBILE',
      Money.fromDecimalString('50.00'),
      new Date('2026-12-17T00:00:00Z'),
    );
    const internetLow = await service.calculateFee(
      'b-net',
      'INTERNET',
      Money.fromDecimalString('200.00'),
      new Date('2026-12-17T00:00:00Z'),
    );
    const internetHigh = await service.calculateFee(
      'b-net',
      'INTERNET',
      Money.fromDecimalString('200.01'),
      new Date('2026-12-17T00:00:00Z'),
    );

    expect(elec.toDecimalString()).toBe('2.50');
    expect(mobile.toDecimalString()).toBe('1.00');
    expect(internetLow.toDecimalString()).toBe('2.00');
    expect(internetHigh.toDecimalString()).toBe('4.00');
  });

  it('applies DB promotion override when active and calculates 40% commission', async () => {
    feeConfigRepository.findByServiceType.mockResolvedValue({
      id: 'cfg-elec',
      serviceType: 'ELECTRICITY',
      feeModel: FeeModel.FIXED,
      fixedAmount: '2.50',
      isPromoActive: true,
      promoBillerId: 'b-elec',
      promoStartDate: '2026-12-01',
      promoEndDate: '2026-12-31',
    } as FeeConfigurationEntity);

    const promoFee = await service.calculateFee(
      'b-elec',
      'ELECTRICITY',
      Money.fromDecimalString('350.00'),
      new Date('2026-12-17T00:00:00Z'),
    );
    expect(promoFee.toDecimalString()).toBe('0.00');

    const promoCommission = await service.calculateCommission(promoFee);
    expect(promoCommission.toDecimalString()).toBe('0.00');

    const recorded = await service.recordCommission({
      paymentId: 'pay-1',
      agentId: 'agent-1',
      feeAmount: Money.fromDecimalString('2.50'),
    });
    expect(recorded.commissionAmount).toBe('1.00');
    expect(recorded.status).toBe(CommissionStatus.CREDITED);
  });

  it('updates fee configuration without redeploy and audits before/after', async () => {
    const updated = await service.updateConfiguration({
      serviceType: 'ELECTRICITY',
      feeModel: FeeModel.FIXED,
      fixedAmount: '3.00',
      actorId: 'admin-1',
      reason: 'Updated tariff',
    });

    expect(updated.fixedAmount).toBe('3.00');
    expect(auditPort.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE_FEE_CONFIG',
        entityType: 'FEE_CONFIGURATION',
      }),
      fakeManager,
    );
  });

  it('rejects negative fees, invalid tier bounds, invalid promo dates, or missing reason', async () => {
    await expect(
      service.updateConfiguration({
        serviceType: 'ELECTRICITY',
        feeModel: FeeModel.FIXED,
        fixedAmount: '-2.00',
        actorId: 'admin-1',
        reason: 'Bad fee',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateConfiguration({
        serviceType: 'INTERNET',
        feeModel: FeeModel.TIERED,
        tierThreshold: '200.00',
        tierLowFee: '5.00',
        tierHighFee: '3.00',
        actorId: 'admin-1',
        reason: 'Inverted tiers',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateConfiguration({
        serviceType: 'ELECTRICITY',
        feeModel: FeeModel.FIXED,
        fixedAmount: '2.50',
        isPromoActive: true,
        promoStartDate: '2026-12-20',
        promoEndDate: '2026-12-10',
        actorId: 'admin-1',
        reason: 'Backwards promo dates',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.updateConfiguration({
        serviceType: 'ELECTRICITY',
        feeModel: FeeModel.FIXED,
        fixedAmount: '2.50',
        actorId: 'admin-1',
        reason: '   ',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('lists default fee configurations when DB table is empty', async () => {
    const configs = await service.listConfigurations();
    expect(configs).toHaveLength(4);
    expect(configs.map((c) => c.serviceType)).toEqual([
      'ELECTRICITY',
      'WATER',
      'MOBILE',
      'INTERNET',
    ]);
  });
});
