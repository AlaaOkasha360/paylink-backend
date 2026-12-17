import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { FeeModel } from '../enum/fee.enum';
import type { ServiceType } from '../interface/fees-commissions.port';

export class UpdateFeeConfigDto {
  @ApiProperty({
    enum: ['ELECTRICITY', 'WATER', 'MOBILE', 'INTERNET'],
    example: 'ELECTRICITY',
  })
  serviceType!: ServiceType;

  @ApiProperty({ enum: FeeModel, example: FeeModel.FIXED })
  feeModel!: FeeModel;

  @ApiPropertyOptional({ example: '2.50', nullable: true })
  fixedAmount?: string | null;

  @ApiPropertyOptional({ example: '0.015', nullable: true })
  percentageRate?: string | null;

  @ApiPropertyOptional({ example: '1.00', nullable: true })
  minimumFee?: string | null;

  @ApiPropertyOptional({ example: '200.00', nullable: true })
  tierThreshold?: string | null;

  @ApiPropertyOptional({ example: '2.00', nullable: true })
  tierLowFee?: string | null;

  @ApiPropertyOptional({ example: '4.00', nullable: true })
  tierHighFee?: string | null;

  @ApiPropertyOptional({ example: false, default: false })
  isPromoActive?: boolean;

  @ApiPropertyOptional({
    example: '7b7f5d22-4c2b-47c3-b592-1973c0f82101',
    nullable: true,
  })
  promoBillerId?: string | null;

  @ApiPropertyOptional({ example: '2026-12-10', nullable: true })
  promoStartDate?: string | null;

  @ApiPropertyOptional({ example: '2026-12-20', nullable: true })
  promoEndDate?: string | null;

  @ApiPropertyOptional({ example: 'admin-1' })
  actorId?: string;

  @ApiProperty({ example: 'Enable December zero-fee electricity campaign' })
  reason!: string;
}

export class FeeConfigResponseDto {
  @ApiProperty({ enum: ['ELECTRICITY', 'WATER', 'MOBILE', 'INTERNET'] })
  serviceType!: ServiceType;

  @ApiProperty({ enum: FeeModel })
  feeModel!: FeeModel;

  @ApiPropertyOptional({ nullable: true })
  fixedAmount?: string | null;

  @ApiPropertyOptional({ nullable: true })
  percentageRate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  minimumFee?: string | null;

  @ApiPropertyOptional({ nullable: true })
  tierThreshold?: string | null;

  @ApiPropertyOptional({ nullable: true })
  tierLowFee?: string | null;

  @ApiPropertyOptional({ nullable: true })
  tierHighFee?: string | null;

  @ApiPropertyOptional()
  isPromoActive?: boolean;

  @ApiPropertyOptional({ nullable: true })
  promoBillerId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  promoStartDate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  promoEndDate?: string | null;
}
