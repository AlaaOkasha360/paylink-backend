import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { DI_TOKENS } from '../../lib/di/tokens';
import { AuditModule } from '../audit/audit.module';
import { BillerCatalogController } from './controller/biller-catalog.controller';
import { BillerServiceEntity } from './model/biller-service.entity';
import { BillerEntity } from './model/biller.entity';
import { BillerServiceRepository } from './repository/biller-service.repository';
import { BillerRepository } from './repository/biller.repository';
import { BillerCatalogPortService } from './service/biller-catalog-port.service';
import { BillerCatalogService } from './service/biller-catalog.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([BillerEntity, BillerServiceEntity]),
    AuditModule,
  ],
  controllers: [BillerCatalogController],
  providers: [
    BillerRepository,
    BillerServiceRepository,
    BillerCatalogService,
    BillerCatalogPortService,
    {
      provide: DI_TOKENS.BILLER_CATALOG_PORT,
      useExisting: BillerCatalogPortService,
    },
  ],
  exports: [DI_TOKENS.BILLER_CATALOG_PORT],
})
export class BillerCatalogModule {}
