import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { DI_TOKENS } from '../../lib/di/tokens';
import { AuditController } from './controller/audit.controller';
import { AuditLogEntity } from './model/audit-log.entity';
import { AuditLogRepository } from './repository/audit-log.repository';
import { AuditService } from './service/audit.service';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLogEntity])],
  controllers: [AuditController],
  providers: [
    AuditLogRepository,
    AuditService,
    {
      provide: DI_TOKENS.AUDIT_PORT,
      useExisting: AuditService,
    },
  ],
  exports: [DI_TOKENS.AUDIT_PORT],
})
export class AuditModule {}
