import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';

import type { PayLinkConfig } from '../../../lib/config/app.config';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { Money } from '../../../lib/utils/money';
import type { AuditPort } from '../../audit/interface/audit.port';
import {
  calculateAgentCommission,
  calculateFeeFromRule,
  type FeeRuleConfig,
} from '../domain/strategy/fee-calculator';
import { CommissionStatus, FeeModel } from '../enum/fee.enum';
import type {
  FeeCalculatorPort,
  ServiceType,
} from '../interface/fees-commissions.port';
import type { CommissionEntity } from '../model/commission.entity';
import type { FeeConfigurationEntity } from '../model/fee-configuration.entity';
import { CommissionRepository } from '../repository/commission.repository';
import { FeeConfigurationRepository } from '../repository/fee-configuration.repository';

export interface UpdateFeeConfigInput {
  serviceType: ServiceType;
  feeModel: FeeModel;
  fixedAmount?: string | null;
  percentageRate?: string | null;
  minimumFee?: string | null;
  tierThreshold?: string | null;
  tierLowFee?: string | null;
  tierHighFee?: string | null;
  isPromoActive?: boolean;
  promoBillerId?: string | null;
  promoStartDate?: string | null;
  promoEndDate?: string | null;
  actorId: string;
  reason: string;
}

export interface RecordCommissionInput {
  paymentId: string;
  agentId: string;
  feeAmount: Money;
}

@Injectable()
export class FeesCommissionsService implements FeeCalculatorPort {
  constructor(
    private readonly dataSource: DataSource,
    private readonly feeConfigRepository: FeeConfigurationRepository,
    private readonly commissionRepository: CommissionRepository,
    private readonly configService: ConfigService<PayLinkConfig, true>,
    @Inject(DI_TOKENS.AUDIT_PORT)
    private readonly auditPort: AuditPort,
  ) {}

  async calculateFee(
    billerId: string,
    serviceType: ServiceType,
    amount: Money,
    date: Date,
  ): Promise<Money> {
    const dbConfig =
      await this.feeConfigRepository.findByServiceType(serviceType);
    const rule = dbConfig
      ? this.toRuleConfig(dbConfig)
      : this.defaultRuleFor(serviceType);

    return calculateFeeFromRule({
      billerId,
      amount,
      date,
      rule,
    });
  }

  async calculateCommission(fee: Money): Promise<Money> {
    const feesConfig = this.configService.get('fees', { infer: true });
    const rate = feesConfig?.agentCommissionRate ?? '0.40';
    return calculateAgentCommission(fee, rate);
  }

  async recordCommission(
    input: RecordCommissionInput,
  ): Promise<CommissionEntity> {
    const feesConfig = this.configService.get('fees', { infer: true });
    const rate = feesConfig?.agentCommissionRate ?? '0.40';
    const commissionAmount = calculateAgentCommission(input.feeAmount, rate);

    return this.commissionRepository.createAndSave({
      paymentId: input.paymentId,
      agentId: input.agentId,
      feeAmount: input.feeAmount.toDecimalString(),
      commissionRate: rate,
      commissionAmount: commissionAmount.toDecimalString(),
      status: CommissionStatus.CREDITED,
      creditedAt: new Date(),
    });
  }

  async listConfigurations(): Promise<FeeRuleConfig[]> {
    const rows = await this.feeConfigRepository.findAll();
    if (rows.length > 0) {
      return rows.map((row) => this.toRuleConfig(row));
    }

    const types: ServiceType[] = ['ELECTRICITY', 'WATER', 'MOBILE', 'INTERNET'];
    return types.map((serviceType) => this.defaultRuleFor(serviceType));
  }

  async updateConfiguration(
    input: UpdateFeeConfigInput,
  ): Promise<FeeConfigurationEntity> {
    const reason = input.reason?.trim();
    if (!reason) {
      throw new BadRequestException(
        'A reason is required when updating fee configuration',
      );
    }

    this.validateConfigInput(input);

    return this.dataSource.transaction(async (manager) => {
      const existing = await this.feeConfigRepository.findByServiceType(
        input.serviceType,
        manager,
      );

      const before = existing
        ? (this.toRuleConfig(existing) as unknown as Record<string, unknown>)
        : null;

      const saved = await this.feeConfigRepository.save(
        {
          ...(existing ? { id: existing.id } : {}),
          serviceType: input.serviceType,
          feeModel: input.feeModel,
          fixedAmount: input.fixedAmount ?? null,
          percentageRate: input.percentageRate ?? null,
          minimumFee: input.minimumFee ?? null,
          tierThreshold: input.tierThreshold ?? null,
          tierLowFee: input.tierLowFee ?? null,
          tierHighFee: input.tierHighFee ?? null,
          isPromoActive: input.isPromoActive ?? false,
          promoBillerId: input.promoBillerId ?? null,
          promoStartDate: input.promoStartDate ?? null,
          promoEndDate: input.promoEndDate ?? null,
        },
        manager,
      );

      await this.auditPort.record(
        {
          actorId: input.actorId?.trim() || 'ADMIN',
          actorType: 'ADMIN',
          action: 'UPDATE_FEE_CONFIG',
          entityType: 'FEE_CONFIGURATION',
          entityId: saved.id,
          before,
          after: this.toRuleConfig(saved) as unknown as Record<string, unknown>,
          reason,
        },
        manager,
      );

      return saved;
    });
  }

  private validateConfigInput(input: UpdateFeeConfigInput): void {
    const moneyFields: Array<[string, string | null | undefined]> = [
      ['fixedAmount', input.fixedAmount],
      ['minimumFee', input.minimumFee],
      ['tierThreshold', input.tierThreshold],
      ['tierLowFee', input.tierLowFee],
      ['tierHighFee', input.tierHighFee],
    ];

    for (const [field, value] of moneyFields) {
      if (value !== undefined && value !== null) {
        let parsed: Money;
        try {
          parsed = Money.fromDecimalString(value);
        } catch {
          throw new BadRequestException(`Invalid ${field}: "${value}"`);
        }
        if (parsed.isNegative()) {
          throw new BadRequestException(`${field} cannot be negative`);
        }
      }
    }

    if (input.percentageRate !== undefined && input.percentageRate !== null) {
      if (!/^\d+(?:\.\d{1,4})?$/.test(input.percentageRate.trim())) {
        throw new BadRequestException(
          `percentageRate must be a non-negative decimal (up to 4 decimals): "${input.percentageRate}"`,
        );
      }
    }

    if (
      input.tierLowFee !== undefined &&
      input.tierLowFee !== null &&
      input.tierHighFee !== undefined &&
      input.tierHighFee !== null
    ) {
      const low = Money.fromDecimalString(input.tierLowFee);
      const high = Money.fromDecimalString(input.tierHighFee);
      if (low.greaterThan(high)) {
        throw new BadRequestException(
          'tierLowFee cannot be greater than tierHighFee',
        );
      }
    }

    if (input.promoStartDate && input.promoEndDate) {
      if (input.promoStartDate > input.promoEndDate) {
        throw new BadRequestException(
          'promoStartDate cannot be after promoEndDate',
        );
      }
    }
  }

  private toRuleConfig(entity: FeeConfigurationEntity): FeeRuleConfig {
    return {
      serviceType: entity.serviceType,
      feeModel: entity.feeModel,
      fixedAmount: entity.fixedAmount,
      percentageRate: entity.percentageRate,
      minimumFee: entity.minimumFee,
      tierThreshold: entity.tierThreshold,
      tierLowFee: entity.tierLowFee,
      tierHighFee: entity.tierHighFee,
      isPromoActive: entity.isPromoActive,
      promoBillerId: entity.promoBillerId,
      promoStartDate: entity.promoStartDate,
      promoEndDate: entity.promoEndDate,
    };
  }

  private defaultRuleFor(serviceType: ServiceType): FeeRuleConfig {
    const fees = this.configService.get('fees', { infer: true });

    if (serviceType === 'MOBILE') {
      return {
        serviceType,
        feeModel: FeeModel.PERCENTAGE,
        percentageRate: fees?.mobilePercentageRate ?? '0.015',
        minimumFee: fees?.mobileMinimumFeeEgp ?? '1.00',
      };
    }

    if (serviceType === 'INTERNET') {
      return {
        serviceType,
        feeModel: FeeModel.TIERED,
        tierThreshold: fees?.internetTierThresholdEgp ?? '200.00',
        tierLowFee: fees?.internetTierLowFeeEgp ?? '2.00',
        tierHighFee: fees?.internetTierHighFeeEgp ?? '4.00',
      };
    }

    return {
      serviceType,
      feeModel: FeeModel.FIXED,
      fixedAmount: fees?.utilityFixedFeeEgp ?? '2.50',
    };
  }
}
