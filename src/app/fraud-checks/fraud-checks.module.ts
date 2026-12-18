import { Module } from '@nestjs/common';
import { DI_TOKENS } from '../../lib/di/tokens';
import { AuditModule } from '../audit/audit.module';
import { LimitsConfigController } from './controller/limits-config.controller';
import { FraudCheckService } from './service/fraud-check.service';

@Module({
  imports: [AuditModule],
  controllers: [LimitsConfigController],
  providers: [
    FraudCheckService,
    { provide: DI_TOKENS.FRAUD_CHECK_PORT, useExisting: FraudCheckService },
  ],
  exports: [DI_TOKENS.FRAUD_CHECK_PORT],
})
export class FraudChecksModule {}
