import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PayLinkConfig } from '../../../lib/config/app.config';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { Money } from '../../../lib/utils/money';
import type { AuditPort } from '../../audit/interface/audit.port';
import { activityWindow } from '../domain/activity-window';
import { buildFraudChain } from '../domain/rule/fraud-chain.factory';
import type { FraudRule } from '../domain/rule/fraud-rule';
import type {
  FraudCheckPort,
  FraudCheckRequest,
  FraudEvaluationResult,
} from '../interface/fraud-checks.port';

export type LimitsConfig = PayLinkConfig['limits'];

export interface UpdateLimitsInput {
  basicDailyLimitEgp?: string;
  verifiedDailyLimitEgp?: string;
  minSinglePaymentEgp?: string;
  maxSinglePaymentEgp?: string;
  velocityMaxPayments?: number;
  velocityWindowSeconds?: number;
  velocityBlockMinutes?: number;
  actorId: string;
  reason: string;
}

@Injectable()
export class FraudCheckService implements FraudCheckPort {
  private limits: LimitsConfig;
  private chain: FraudRule;

  constructor(
    config: ConfigService,
    @Optional()
    @Inject(DI_TOKENS.AUDIT_PORT)
    private readonly auditPort?: AuditPort,
  ) {
    const initial = config.getOrThrow<LimitsConfig>('limits');
    this.limits = { ...initial };
    this.chain = this.createChain(this.limits);
  }

  getLimits(): LimitsConfig {
    return { ...this.limits };
  }

  async updateLimits(input: UpdateLimitsInput): Promise<LimitsConfig> {
    const reason = input.reason?.trim();
    if (!reason) {
      throw new BadRequestException(
        'A reason is required when updating limit configuration',
      );
    }

    const minSingle = this.parsePositiveMoney(
      input.minSinglePaymentEgp ?? this.limits.minSinglePaymentEgp,
      'minSinglePaymentEgp',
    );
    const maxSingle = this.parsePositiveMoney(
      input.maxSinglePaymentEgp ?? this.limits.maxSinglePaymentEgp,
      'maxSinglePaymentEgp',
    );
    if (minSingle.greaterThan(maxSingle)) {
      throw new BadRequestException(
        'minSinglePaymentEgp cannot exceed maxSinglePaymentEgp',
      );
    }

    const basicDaily = this.parsePositiveMoney(
      input.basicDailyLimitEgp ?? this.limits.basicDailyLimitEgp,
      'basicDailyLimitEgp',
    );
    const verifiedDaily = this.parsePositiveMoney(
      input.verifiedDailyLimitEgp ?? this.limits.verifiedDailyLimitEgp,
      'verifiedDailyLimitEgp',
    );
    if (basicDaily.greaterThan(verifiedDaily)) {
      throw new BadRequestException(
        'basicDailyLimitEgp cannot exceed verifiedDailyLimitEgp',
      );
    }

    const velocityMaxPayments = this.parsePositiveInteger(
      input.velocityMaxPayments ?? this.limits.velocityMaxPayments,
      'velocityMaxPayments',
    );
    const velocityWindowSeconds = this.parsePositiveInteger(
      input.velocityWindowSeconds ?? this.limits.velocityWindowSeconds,
      'velocityWindowSeconds',
    );
    const velocityBlockMinutes = this.parsePositiveInteger(
      input.velocityBlockMinutes ?? this.limits.velocityBlockMinutes,
      'velocityBlockMinutes',
    );

    const before = { ...this.limits };
    const next: LimitsConfig = {
      basicDailyLimitEgp: basicDaily.toDecimalString(),
      verifiedDailyLimitEgp: verifiedDaily.toDecimalString(),
      minSinglePaymentEgp: minSingle.toDecimalString(),
      maxSinglePaymentEgp: maxSingle.toDecimalString(),
      velocityMaxPayments,
      velocityWindowSeconds,
      velocityBlockMinutes,
    };

    const nextChain = this.createChain(next);
    this.limits = next;
    this.chain = nextChain;

    if (this.auditPort) {
      await this.auditPort.record({
        actorId: input.actorId?.trim() || 'ADMIN',
        actorType: 'ADMIN',
        action: 'UPDATE_LIMITS_CONFIG',
        entityType: 'LIMITS_CONFIGURATION',
        entityId: 'GLOBAL',
        before: { ...before },
        after: { ...next },
        reason,
      });
    }

    return { ...this.limits };
  }

  activityWindow(now: Date) {
    const { velocityWindowSeconds, velocityBlockMinutes } = this.limits;
    return activityWindow(now, velocityWindowSeconds, velocityBlockMinutes);
  }

  async evaluate(request: FraudCheckRequest): Promise<FraudEvaluationResult> {
    const reason = this.chain.handle(request);
    return reason ? { allowed: false, reason } : { allowed: true };
  }

  private createChain(limits: LimitsConfig): FraudRule {
    return buildFraudChain({
      minSinglePayment: Money.fromDecimalString(limits.minSinglePaymentEgp),
      maxSinglePayment: Money.fromDecimalString(limits.maxSinglePaymentEgp),
      basicDailyLimit: Money.fromDecimalString(limits.basicDailyLimitEgp),
      verifiedDailyLimit: Money.fromDecimalString(limits.verifiedDailyLimitEgp),
      velocityMaxPayments: limits.velocityMaxPayments,
    });
  }

  private parsePositiveMoney(value: string, fieldName: string): Money {
    let parsed: Money;
    try {
      parsed = Money.fromDecimalString(String(value));
    } catch {
      throw new BadRequestException(`Invalid ${fieldName}: "${String(value)}"`);
    }
    if (!parsed.isPositive()) {
      throw new BadRequestException(`${fieldName} must be greater than 0.00`);
    }
    return parsed;
  }

  private parsePositiveInteger(value: number, fieldName: string): number {
    if (!Number.isInteger(value) || value <= 0) {
      throw new BadRequestException(`${fieldName} must be a positive integer`);
    }
    return value;
  }
}
