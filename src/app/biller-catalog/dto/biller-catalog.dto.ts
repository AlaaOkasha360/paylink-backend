import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import {
  BillerProtocol,
  BillerServiceType,
  BillerStatus,
} from '../enum/biller-catalog.enum';
import type { BillerServiceEntity } from '../model/biller-service.entity';
import type { BillerEntity } from '../model/biller.entity';

export class CreateBillerServiceDto {
  @ApiProperty({ example: 'Residential Electricity Bill' })
  serviceName!: string;

  @ApiProperty({
    enum: BillerServiceType,
    example: BillerServiceType.ELECTRICITY,
  })
  serviceType!: BillerServiceType;

  @ApiPropertyOptional({ example: '5.00', default: '5.00' })
  minAmount?: string;

  @ApiPropertyOptional({ example: '10000.00', default: '10000.00' })
  maxAmount?: string;

  @ApiProperty({ type: [String], example: ['meterNumber'] })
  requiredFields!: string[];
}

export class CreateBillerDto {
  @ApiProperty({ example: 'ElectroCo' })
  name!: string;

  @ApiProperty({ example: 'electroco' })
  code!: string;

  @ApiProperty({ enum: BillerProtocol, example: BillerProtocol.REST_JSON })
  protocol!: BillerProtocol;

  @ApiPropertyOptional({ example: 10, default: 10 })
  timeoutSeconds?: number;

  @ApiPropertyOptional({ type: [CreateBillerServiceDto] })
  services?: CreateBillerServiceDto[];

  @ApiPropertyOptional({ example: 'admin-1' })
  actorId?: string;

  @ApiProperty({ example: 'Onboard ElectroCo electricity biller' })
  reason!: string;
}

export class UpdateBillerDto {
  @ApiPropertyOptional({ example: 'ElectroCo Egypt' })
  name?: string;

  @ApiPropertyOptional({ enum: BillerProtocol })
  protocol?: BillerProtocol;

  @ApiPropertyOptional({ example: 10 })
  timeoutSeconds?: number;

  @ApiPropertyOptional({ example: false })
  isEnabled?: boolean;

  @ApiPropertyOptional({ example: 'admin-1' })
  actorId?: string;

  @ApiProperty({ example: 'Temporary maintenance window' })
  reason!: string;
}

export class AddBillerServiceDto extends CreateBillerServiceDto {
  @ApiPropertyOptional({ example: 'admin-1' })
  actorId?: string;

  @ApiProperty({ example: 'Add prepaid meter recharge service' })
  reason!: string;
}

export class UpdateBillerServiceDto {
  @ApiPropertyOptional({ example: 'Commercial Electricity Bill' })
  serviceName?: string;

  @ApiPropertyOptional({ enum: BillerServiceType })
  serviceType?: BillerServiceType;

  @ApiPropertyOptional({ example: '10.00' })
  minAmount?: string;

  @ApiPropertyOptional({ example: '10000.00' })
  maxAmount?: string;

  @ApiPropertyOptional({ type: [String], example: ['meterNumber'] })
  requiredFields?: string[];

  @ApiPropertyOptional({ example: false })
  isEnabled?: boolean;

  @ApiPropertyOptional({ example: 'admin-1' })
  actorId?: string;

  @ApiProperty({ example: 'Disable service during tariff update' })
  reason!: string;
}

export class BillerServiceResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  billerId!: string;

  @ApiProperty({ example: 'Residential Electricity Bill' })
  serviceName!: string;

  @ApiProperty({ enum: BillerServiceType })
  serviceType!: BillerServiceType;

  @ApiProperty({ example: '5.00' })
  minAmount!: string;

  @ApiProperty({ example: '10000.00' })
  maxAmount!: string;

  @ApiProperty({ type: [String], example: ['meterNumber'] })
  requiredFields!: string[];

  @ApiProperty({ example: true })
  isEnabled!: boolean;

  static fromEntity(entity: BillerServiceEntity): BillerServiceResponseDto {
    return {
      id: entity.id,
      billerId: entity.billerId,
      serviceName: entity.serviceName,
      serviceType: entity.serviceType,
      minAmount: entity.minAmount,
      maxAmount: entity.maxAmount,
      requiredFields: entity.requiredFields,
      isEnabled: entity.isEnabled,
    };
  }
}

export class BillerResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'ElectroCo' })
  name!: string;

  @ApiProperty({ example: 'electroco' })
  code!: string;

  @ApiProperty({ enum: BillerProtocol })
  protocol!: BillerProtocol;

  @ApiProperty({ enum: BillerStatus })
  status!: BillerStatus;

  @ApiProperty({ example: 10 })
  timeoutSeconds!: number;

  @ApiProperty({ example: true })
  isEnabled!: boolean;

  @ApiPropertyOptional({ type: [BillerServiceResponseDto] })
  services?: BillerServiceResponseDto[];

  static fromEntity(
    entity: BillerEntity,
    services?: BillerServiceEntity[],
  ): BillerResponseDto {
    return {
      id: entity.id,
      name: entity.name,
      code: entity.code,
      protocol: entity.protocol,
      status: entity.status,
      timeoutSeconds: entity.timeoutSeconds,
      isEnabled: entity.isEnabled,
      ...(services
        ? { services: services.map((s) => BillerServiceResponseDto.fromEntity(s)) }
        : {}),
    };
  }
}
