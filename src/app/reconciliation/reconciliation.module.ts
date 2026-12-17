import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditModule } from '../audit/audit.module';
import { ReconciliationController } from './controller/reconciliation.controller';
import { RECONCILIATION_PAYMENT_LOOKUP_PORT } from './interface/reconciliation-payment-lookup.port';
import { SettlementRecordEntity } from './model/settlement-record.entity';
import { SettlementRecordRepository } from './repository/settlement-record.repository';
import { ReconciliationService } from './service/reconciliation.service';
import { SettlementUploadedObserver } from './service/settlement-uploaded.observer';

@Module({
  imports: [TypeOrmModule.forFeature([SettlementRecordEntity]), AuditModule],
  controllers: [ReconciliationController],
  providers: [
    SettlementRecordRepository,
    {
      provide: RECONCILIATION_PAYMENT_LOOKUP_PORT,
      useExisting: SettlementRecordRepository,
    },
    ReconciliationService,
    SettlementUploadedObserver,
  ],
})
export class ReconciliationModule {}
