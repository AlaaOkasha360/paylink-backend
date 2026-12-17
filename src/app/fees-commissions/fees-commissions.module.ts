import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { DI_TOKENS } from '../../lib/di/tokens';
import { AuditModule } from '../audit/audit.module';
import { FeesCommissionsController } from './controller/fees-commissions.controller';
import { CommissionEntity } from './model/commission.entity';
import { FeeConfigurationEntity } from './model/fee-configuration.entity';
import { CommissionRepository } from './repository/commission.repository';
import { FeeConfigurationRepository } from './repository/fee-configuration.repository';
import { FeesCommissionsService } from './service/fees-commissions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([FeeConfigurationEntity, CommissionEntity]),
    AuditModule,
  ],
  controllers: [FeesCommissionsController],
  providers: [
    FeeConfigurationRepository,
    CommissionRepository,
    FeesCommissionsService,
    {
      provide: DI_TOKENS.FEE_CALCULATOR_PORT,
      useExisting: FeesCommissionsService,
    },
  ],
  exports: [DI_TOKENS.FEE_CALCULATOR_PORT],
})
export class FeesCommissionsModule {}
