import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import {
  AccountStatus,
  AccountType,
  VerificationLevel,
} from '../enum/account.enum';
import type { AccountEntity } from '../model/account.entity';

export class RegisterAccountDto {
  @ApiProperty({ example: 'Sara Ahmed' })
  fullName!: string;

  @ApiProperty({ example: 'sara.ahmed@example.com' })
  email!: string;

  @ApiProperty({ example: '+201001234567' })
  phone!: string;

  @ApiPropertyOptional({ enum: ['en', 'ar'], default: 'en' })
  locale?: 'en' | 'ar';

  @ApiPropertyOptional({
    enum: AccountType,
    default: AccountType.CUSTOMER,
  })
  accountType?: AccountType;
}

export class VerifyAccountDto {
  @ApiProperty({
    description: 'Whether KYC verification was approved',
    example: true,
  })
  approved!: boolean;

  @ApiPropertyOptional({ example: 'admin-1' })
  actorId?: string;

  @ApiPropertyOptional({ example: 'National ID verified' })
  reason?: string;
}

export class AccountResponseDto {
  @ApiProperty({ example: '7b7f5d22-4c2b-47c3-b592-1973c0f82101' })
  id!: string;

  @ApiProperty({ example: 'CUS-8A3F10C2' })
  customerId!: string;

  @ApiProperty({ example: 'Sara Ahmed' })
  fullName!: string;

  @ApiProperty({ example: 'sara.ahmed@example.com' })
  email!: string;

  @ApiProperty({ example: '+201001234567' })
  phone!: string;

  @ApiProperty({ enum: ['en', 'ar'], example: 'en' })
  locale!: 'en' | 'ar';

  @ApiProperty({ enum: AccountType, example: AccountType.CUSTOMER })
  accountType!: AccountType;

  @ApiProperty({ enum: VerificationLevel, example: VerificationLevel.BASIC })
  verificationLevel!: VerificationLevel;

  @ApiProperty({ enum: AccountStatus, example: AccountStatus.ACTIVE })
  status!: AccountStatus;

  @ApiProperty({ example: '5000.00' })
  dailyLimit!: string;

  @ApiPropertyOptional({ example: '2b8e21a2-7b31-428d-8fd2-3d120829fa10' })
  walletId?: string;

  @ApiProperty({ example: '2026-12-17T00:00:00.000Z' })
  createdAt!: string;

  static fromEntity(
    entity: AccountEntity,
    walletId?: string,
  ): AccountResponseDto {
    return {
      id: entity.id,
      customerId: entity.customerId,
      fullName: entity.fullName,
      email: entity.email,
      phone: entity.phone,
      locale: entity.locale,
      accountType: entity.accountType,
      verificationLevel: entity.verificationLevel,
      status: entity.status,
      dailyLimit: entity.dailyLimit,
      ...(walletId ? { walletId } : {}),
      createdAt: entity.createdAt.toISOString(),
    };
  }
}
