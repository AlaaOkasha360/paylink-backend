import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditModule } from '../audit/audit.module';
import { BillerCatalogController } from './controller/biller-catalog.controller';
import { BillerServiceEntity } from './model/biller-service.entity';
import { BillerEntity } from './model/biller.entity';
import { BillerServiceRepository } from './repository/biller-service.repository';
import { BillerRepository } from './repository/biller.repository';
import { BillerCatalogService } from './service/biller-catalog.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([BillerEntity, BillerServiceEntity]),
    AuditModule,
  ],
  controllers: [BillerCatalogController],
  providers: [BillerRepository, BillerServiceRepository, BillerCatalogService],
})
export class BillerCatalogModule {}
