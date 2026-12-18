import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { AuditModule } from '../../src/app/audit/audit.module';
import { BillerIntegrationModule } from '../../src/app/biller-integration/biller-integration.module';
import { RetrySchedulerService } from '../../src/app/biller-integration/command/retry-scheduler.service';
import { LimitsConfigController } from '../../src/app/fraud-checks/controller/limits-config.controller';
import { FraudChecksModule } from '../../src/app/fraud-checks/fraud-checks.module';
import type { FraudCheckPort } from '../../src/app/fraud-checks/interface/fraud-checks.port';
import { FraudCheckService } from '../../src/app/fraud-checks/service/fraud-check.service';
import type { UnknownPaymentSchedulerPort } from '../../src/app/payment-processing/interface/unknown-payment-scheduler.port';
import { loadPayLinkConfig } from '../../src/lib/config/app.config';
import { DI_TOKENS } from '../../src/lib/di/tokens';
import { Money } from '../../src/lib/utils/money';

describe('Final integration DI wiring & Swagger coverage', () => {
  it('binds DI_TOKENS.UNKNOWN_PAYMENT_SCHEDULER to RetrySchedulerService in BillerIntegrationModule', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [loadPayLinkConfig] }),
        BillerIntegrationModule,
      ],
    }).compile();

    const schedulerByToken = moduleRef.get<UnknownPaymentSchedulerPort>(
      DI_TOKENS.UNKNOWN_PAYMENT_SCHEDULER,
    );
    const schedulerByClass = moduleRef.get(RetrySchedulerService);

    expect(schedulerByToken).toBe(schedulerByClass);

    schedulerByToken.scheduleForUnknownPayment('PAY-WIRE-1', 'electroco');
    expect(schedulerByClass.getJobStatus('PAY-WIRE-1')?.state).toBe(
      'SCHEDULED',
    );

    await moduleRef.close();
  });

  it('shares a single FraudCheckService instance between LimitsConfigController and FRAUD_CHECK_PORT, and documents /admin/config/limits in Swagger', async () => {
    const auditRecord = jest.fn().mockResolvedValue(undefined);

    @Module({
      providers: [
        { provide: DI_TOKENS.AUDIT_PORT, useValue: { record: auditRecord } },
      ],
      exports: [DI_TOKENS.AUDIT_PORT],
    })
    class MockAuditModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, load: [loadPayLinkConfig] }),
        FraudChecksModule,
      ],
    })
      .overrideModule(AuditModule)
      .useModule(MockAuditModule)
      .compile();

    const app = moduleRef.createNestApplication();
    await app.init();

    const controller = moduleRef.get(LimitsConfigController);
    const service = moduleRef.get(FraudCheckService);
    const port = moduleRef.get<FraudCheckPort>(DI_TOKENS.FRAUD_CHECK_PORT);

    expect(port).toBe(service);

    await controller.updateLimits({
      minSinglePaymentEgp: '25.00',
      actorId: 'admin-1',
      reason: 'Raise minimum for wiring test',
    });

    const verdict = await port.evaluate({
      account: {
        accountId: 'acc-1',
        verificationLevel: 'BASIC',
        status: 'ACTIVE',
      },
      billAmount: Money.fromDecimalString('10.00'),
      totalAmount: Money.fromDecimalString('12.50'),
      activity: {
        spentToday: Money.fromDecimalString('0.00'),
        paymentsInWindow: 0,
        velocityBlockedAt: null,
      },
    });
    expect(verdict).toEqual({
      allowed: false,
      reason: 'SINGLE_PAYMENT_BELOW_MINIMUM',
    });
    expect(auditRecord).toHaveBeenCalledTimes(1);

    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().setTitle('PayLink API').setVersion('0.0.1').build(),
    );
    expect(document.paths['/admin/config/limits']?.get).toBeDefined();
    expect(document.paths['/admin/config/limits']?.patch).toBeDefined();

    await app.close();
  });
});
