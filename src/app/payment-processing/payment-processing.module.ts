import { Global, Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransactionModule } from '../../lib/db/transaction-runner';
import { DI_TOKENS } from '../../lib/di/tokens';
import { SystemClock } from '../../pkg/clock/clock.port';
import { AccountsWalletModule } from '../accounts-wallet/accounts-wallet.module';
import { BillerCatalogModule } from '../biller-catalog/biller-catalog.module';
import { BillerIntegrationModule } from '../biller-integration/biller-integration.module';
import { FeesCommissionsModule } from '../fees-commissions/fees-commissions.module';
import { FraudChecksModule } from '../fraud-checks/fraud-checks.module';
import { PaymentsController } from './controller/payments.controller';
import { SupportController } from './controller/support.controller';
import { DomainErrorFilter } from './filter/domain-error.filter';
import { PaymentStatusLog } from './model/payment-status-log.entity';
import { Payment } from './model/payment.entity';
import { PaymentRepository } from './repository/payment.repository';
import { TypeOrmPaymentRepository } from './repository/typeorm-payment.repository';
import { IdempotencyService } from './service/idempotency.service';
import { PaymentResultService } from './service/payment-result.service';
import { PaymentTransitions } from './service/payment-transitions.service';
import { PaymentQueryService } from './service/payment-query.service';
import { PaymentSupportService } from './service/payment-support.service';
import { PaymentService } from './service/payment.service';

/**
 * Global so that Member 3's callback, retry and reconciliation services can inject
 * DI_TOKENS.PAYMENT_RESULT_PORT without BillerIntegrationModule importing this module
 * (this module imports BillerIntegrationModule, so the reverse import would be a cycle).
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, PaymentStatusLog]),
    TransactionModule,
    AccountsWalletModule,
    BillerCatalogModule,
    FeesCommissionsModule,
    FraudChecksModule,
    BillerIntegrationModule,
  ],
  controllers: [PaymentsController, SupportController],
  providers: [
    // Turns a DomainError into a 4xx answer for the whole application.
    { provide: APP_FILTER, useClass: DomainErrorFilter },
    PaymentQueryService,
    PaymentSupportService,
    { provide: PaymentRepository, useClass: TypeOrmPaymentRepository },
    { provide: DI_TOKENS.CLOCK_PORT, useClass: SystemClock },
    PaymentTransitions,
    IdempotencyService,
    PaymentResultService,
    { provide: DI_TOKENS.PAYMENT_RESULT_PORT, useExisting: PaymentResultService },
    PaymentService,
  ],
  exports: [DI_TOKENS.PAYMENT_RESULT_PORT, PaymentService, PaymentRepository],
})
export class PaymentProcessingModule {}
