import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class LimitsConfigResponseDto {
  @ApiProperty({ example: '5000.00' })
  basicDailyLimitEgp!: string;

  @ApiProperty({ example: '30000.00' })
  verifiedDailyLimitEgp!: string;

  @ApiProperty({ example: '5.00' })
  minSinglePaymentEgp!: string;

  @ApiProperty({ example: '10000.00' })
  maxSinglePaymentEgp!: string;

  @ApiProperty({ example: 5 })
  velocityMaxPayments!: number;

  @ApiProperty({ example: 60 })
  velocityWindowSeconds!: number;

  @ApiProperty({ example: 10 })
  velocityBlockMinutes!: number;
}

export class UpdateLimitsConfigDto {
  @ApiPropertyOptional({ example: '5000.00' })
  basicDailyLimitEgp?: string;

  @ApiPropertyOptional({ example: '30000.00' })
  verifiedDailyLimitEgp?: string;

  @ApiPropertyOptional({ example: '5.00' })
  minSinglePaymentEgp?: string;

  @ApiPropertyOptional({ example: '10000.00' })
  maxSinglePaymentEgp?: string;

  @ApiPropertyOptional({ example: 5 })
  velocityMaxPayments?: number;

  @ApiPropertyOptional({ example: 60 })
  velocityWindowSeconds?: number;

  @ApiPropertyOptional({ example: 10 })
  velocityBlockMinutes?: number;

  @ApiPropertyOptional({ example: 'admin-1' })
  actorId?: string;

  @ApiProperty({ example: 'Raise basic daily limit for Ramadan campaign' })
  reason!: string;
}
