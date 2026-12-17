import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import type { AuditActorType } from '../interface/audit.port';
import type { AuditLogEntity } from '../model/audit-log.entity';

export class AuditLogResponseDto {
  @ApiProperty({ example: '9e2e2f8a-22a0-4f7c-9c83-2ef087f1c2d1' })
  id!: string;

  @ApiProperty({ example: 'SYSTEM' })
  actorId!: string;

  @ApiProperty({
    enum: ['CUSTOMER', 'AGENT', 'ADMIN', 'SUPPORT', 'SYSTEM'],
    example: 'SYSTEM',
  })
  actorType!: AuditActorType;

  @ApiProperty({ example: 'HOLD_FUNDS' })
  action!: string;

  @ApiProperty({ example: 'LEDGER_ENTRY' })
  entityType!: string;

  @ApiProperty({ example: '5f1b77c2-9d7a-4b40-9f18-8c00201f98ab' })
  entityId!: string;

  @ApiPropertyOptional({ type: Object, nullable: true })
  beforeState!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: Object, nullable: true })
  afterState!: Record<string, unknown> | null;

  @ApiProperty({ example: 'Payment hold for reference PAY-10001' })
  reason!: string;

  @ApiProperty({ example: '2026-12-17T00:00:00.000Z' })
  createdAt!: string;

  static fromEntity(entity: AuditLogEntity): AuditLogResponseDto {
    return {
      id: entity.id,
      actorId: entity.actorId,
      actorType: entity.actorType,
      action: entity.action,
      entityType: entity.entityType,
      entityId: entity.entityId,
      beforeState: entity.beforeState,
      afterState: entity.afterState,
      reason: entity.reason,
      createdAt: entity.createdAt.toISOString(),
    };
  }
}
