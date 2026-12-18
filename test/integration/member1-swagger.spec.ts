import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';

import { AccountsController } from '../../src/app/accounts-wallet/controller/accounts.controller';
import { WalletsController } from '../../src/app/accounts-wallet/controller/wallets.controller';
import { AccountsService } from '../../src/app/accounts-wallet/service/accounts.service';
import { WalletService } from '../../src/app/accounts-wallet/service/wallet.service';
import { AuditController } from '../../src/app/audit/controller/audit.controller';
import { AuditService } from '../../src/app/audit/service/audit.service';
import { BillerCatalogController } from '../../src/app/biller-catalog/controller/biller-catalog.controller';
import { BillerCatalogService } from '../../src/app/biller-catalog/service/biller-catalog.service';
import { FeesCommissionsController } from '../../src/app/fees-commissions/controller/fees-commissions.controller';
import { FeesCommissionsService } from '../../src/app/fees-commissions/service/fees-commissions.service';
import { ReconciliationController } from '../../src/app/reconciliation/controller/reconciliation.controller';
import { ReconciliationService } from '../../src/app/reconciliation/service/reconciliation.service';

describe('OpenAPI / Swagger documentation for all 17 Member 1 endpoints', () => {
  it('documents every Member 1 endpoint across accounts, wallets, catalog, fees, audit, and reconciliation', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        AccountsController,
        WalletsController,
        BillerCatalogController,
        FeesCommissionsController,
        AuditController,
        ReconciliationController,
      ],
      providers: [
        { provide: AccountsService, useValue: {} },
        { provide: WalletService, useValue: {} },
        { provide: BillerCatalogService, useValue: {} },
        { provide: FeesCommissionsService, useValue: {} },
        { provide: AuditService, useValue: {} },
        { provide: ReconciliationService, useValue: {} },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    await app.init();

    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('PayLink API').setVersion('0.0.1').build(),
    );

    const expectedEndpoints: Array<[string, 'get' | 'post' | 'patch']> = [
      ['/accounts', 'post'],
      ['/accounts/{id}', 'get'],
      ['/accounts/{id}/verify', 'patch'],
      ['/wallets/{accountId}/balance', 'get'],
      ['/wallets/{accountId}/transactions', 'get'],
      ['/wallets/{accountId}/top-ups', 'post'],
      ['/billers', 'get'],
      ['/billers/{id}/services', 'get'],
      ['/admin/billers', 'post'],
      ['/admin/billers/{id}', 'patch'],
      ['/admin/billers/{id}/services', 'post'],
      ['/admin/billers/{id}/services/{serviceId}', 'patch'],
      ['/admin/config/fees', 'get'],
      ['/admin/config/fees', 'patch'],
      ['/admin/audit-logs', 'get'],
      ['/reconciliation/upload', 'post'],
      ['/reconciliation/reports/{date}', 'get'],
    ];

    expect(expectedEndpoints).toHaveLength(17);

    for (const [path, method] of expectedEndpoints) {
      expect(document.paths[path]?.[method]).toBeDefined();
    }

    await app.close();
  });
});
