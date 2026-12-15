import { Module } from '@nestjs/common';
import { DI_TOKENS } from '../../lib/di/tokens';
import { FraudCheckService } from './service/fraud-check.service';

@Module({
  providers: [{ provide: DI_TOKENS.FRAUD_CHECK_PORT, useClass: FraudCheckService }],
  exports: [DI_TOKENS.FRAUD_CHECK_PORT],
})
export class FraudChecksModule {}
