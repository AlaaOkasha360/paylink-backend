import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransactionModule } from '../../lib/db/transaction-runner';
import { DI_TOKENS } from '../../lib/di/tokens';
import { SystemClock } from '../../pkg/clock/clock.port';
import { PaymentStatusLog } from './model/payment-status-log.entity';
import { Payment } from './model/payment.entity';
import { PaymentRepository } from './repository/payment.repository';
import { TypeOrmPaymentRepository } from './repository/typeorm-payment.repository';
import { IdempotencyService } from './service/idempotency.service';
import { PaymentTransitions } from './service/payment-transitions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, PaymentStatusLog]),
    TransactionModule,
  ],
  providers: [
    { provide: PaymentRepository, useClass: TypeOrmPaymentRepository },
    { provide: DI_TOKENS.CLOCK_PORT, useClass: SystemClock },
    PaymentTransitions,
    IdempotencyService,
  ],
})
export class PaymentProcessingModule {}
