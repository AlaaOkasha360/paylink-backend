import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { DI_TOKENS } from '../../../lib/di/tokens';
import { Money } from '../../../lib/utils/money';
import type { AuditPort } from '../../audit/interface/audit.port';
import {
  BillerProtocol,
  BillerServiceType,
  BillerStatus,
} from '../enum/biller-catalog.enum';
import type { BillerServiceEntity } from '../model/biller-service.entity';
import type { BillerEntity } from '../model/biller.entity';
import { BillerServiceRepository } from '../repository/biller-service.repository';
import { BillerRepository } from '../repository/biller.repository';

export interface CreateBillerServiceInput {
  serviceName: string;
  serviceType: BillerServiceType;
  minAmount?: string;
  maxAmount?: string;
  requiredFields: string[];
}

export interface CreateBillerInput {
  name: string;
  code: string;
  protocol: BillerProtocol;
  timeoutSeconds?: number;
  services?: CreateBillerServiceInput[];
  actorId: string;
  reason: string;
}

export interface UpdateBillerInput {
  name?: string;
  protocol?: BillerProtocol;
  timeoutSeconds?: number;
  isEnabled?: boolean;
  actorId: string;
  reason: string;
}

export interface BillerWithServices {
  biller: BillerEntity;
  services: BillerServiceEntity[];
}

@Injectable()
export class BillerCatalogService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly billerRepository: BillerRepository,
    private readonly billerServiceRepository: BillerServiceRepository,
    @Inject(DI_TOKENS.AUDIT_PORT)
    private readonly auditPort: AuditPort,
  ) {}

  async listBillers(includeDisabled = false): Promise<BillerEntity[]> {
    return this.billerRepository.findAll(includeDisabled);
  }

  async listServicesForBiller(
    billerId: string,
    includeDisabled = false,
  ): Promise<BillerServiceEntity[]> {
    const biller = await this.billerRepository.findById(billerId);
    if (!biller) {
      throw new NotFoundException(`Biller ${billerId} not found`);
    }
    return this.billerServiceRepository.findByBillerId(
      billerId,
      includeDisabled,
    );
  }

  async createBiller(input: CreateBillerInput): Promise<BillerWithServices> {
    const name = input.name?.trim();
    const code = input.code?.trim().toLowerCase();
    const reason = input.reason?.trim();

    if (!name || !code) {
      throw new BadRequestException('Biller name and code are required');
    }
    if (!reason) {
      throw new BadRequestException(
        'A reason is required for admin biller creation',
      );
    }

    const timeoutSeconds = input.timeoutSeconds ?? 10;
    if (!Number.isInteger(timeoutSeconds) || timeoutSeconds <= 0) {
      throw new BadRequestException(
        'timeoutSeconds must be a positive integer',
      );
    }

    const existing = await this.billerRepository.findByCode(code);
    if (existing) {
      throw new ConflictException(`Biller with code "${code}" already exists`);
    }

    const validatedServices = (input.services ?? []).map((svc) => {
      const min = this.parseNonNegativeMoney(
        svc.minAmount ?? '5.00',
        'minAmount',
      );
      const max = this.parseNonNegativeMoney(
        svc.maxAmount ?? '10000.00',
        'maxAmount',
      );
      if (min.greaterThan(max)) {
        throw new BadRequestException(
          `Service "${svc.serviceName}" minAmount cannot exceed maxAmount`,
        );
      }
      return {
        serviceName: svc.serviceName.trim(),
        serviceType: svc.serviceType,
        minAmount: min.toDecimalString(),
        maxAmount: max.toDecimalString(),
        requiredFields: svc.requiredFields ?? [],
        isEnabled: true,
      };
    });

    return this.dataSource.transaction(async (manager) => {
      const biller = await this.billerRepository.createAndSave(
        {
          name,
          code,
          protocol: input.protocol,
          status: BillerStatus.ACTIVE,
          timeoutSeconds,
          isEnabled: true,
        },
        manager,
      );

      const services =
        validatedServices.length > 0
          ? await this.billerServiceRepository.createMany(
              validatedServices.map((svc) => ({
                ...svc,
                billerId: biller.id,
              })),
              manager,
            )
          : [];

      await this.auditPort.record(
        {
          actorId: input.actorId?.trim() || 'ADMIN',
          actorType: 'ADMIN',
          action: 'CREATE_BILLER',
          entityType: 'BILLER',
          entityId: biller.id,
          before: null,
          after: {
            code: biller.code,
            name: biller.name,
            protocol: biller.protocol,
            isEnabled: biller.isEnabled,
            serviceCount: services.length,
          },
          reason,
        },
        manager,
      );

      return { biller, services };
    });
  }

  async updateBiller(
    billerId: string,
    input: UpdateBillerInput,
  ): Promise<BillerEntity> {
    const reason = input.reason?.trim();
    if (!reason) {
      throw new BadRequestException(
        'A reason is required for admin biller updates',
      );
    }

    const biller = await this.billerRepository.findById(billerId);
    if (!biller) {
      throw new NotFoundException(`Biller ${billerId} not found`);
    }

    if (
      input.timeoutSeconds !== undefined &&
      (!Number.isInteger(input.timeoutSeconds) || input.timeoutSeconds <= 0)
    ) {
      throw new BadRequestException(
        'timeoutSeconds must be a positive integer',
      );
    }

    return this.dataSource.transaction(async (manager) => {
      const before = {
        name: biller.name,
        protocol: biller.protocol,
        timeoutSeconds: biller.timeoutSeconds,
        status: biller.status,
        isEnabled: biller.isEnabled,
      };

      if (input.name !== undefined) {
        const trimmed = input.name.trim();
        if (!trimmed) {
          throw new BadRequestException('Biller name cannot be empty');
        }
        biller.name = trimmed;
      }
      if (input.protocol !== undefined) {
        biller.protocol = input.protocol;
      }
      if (input.timeoutSeconds !== undefined) {
        biller.timeoutSeconds = input.timeoutSeconds;
      }
      if (input.isEnabled !== undefined) {
        biller.isEnabled = input.isEnabled;
        biller.status = input.isEnabled
          ? BillerStatus.ACTIVE
          : BillerStatus.DISABLED;
      }

      const updated = await this.billerRepository.save(biller, manager);

      const action =
        input.isEnabled === false ? 'DISABLE_BILLER' : 'UPDATE_BILLER';

      await this.auditPort.record(
        {
          actorId: input.actorId?.trim() || 'ADMIN',
          actorType: 'ADMIN',
          action,
          entityType: 'BILLER',
          entityId: updated.id,
          before,
          after: {
            name: updated.name,
            protocol: updated.protocol,
            timeoutSeconds: updated.timeoutSeconds,
            status: updated.status,
            isEnabled: updated.isEnabled,
          },
          reason,
        },
        manager,
      );

      return updated;
    });
  }

  private parseNonNegativeMoney(value: string, fieldName: string): Money {
    let parsed: Money;
    try {
      parsed = Money.fromDecimalString(value);
    } catch {
      throw new BadRequestException(`Invalid ${fieldName}: "${value}"`);
    }
    if (parsed.isNegative()) {
      throw new BadRequestException(`${fieldName} cannot be negative`);
    }
    return parsed;
  }
}
