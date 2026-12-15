import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransactionModule } from '../../lib/db/transaction-runner';
import { PaymentStatusLog } from './model/payment-status-log.entity';
import { Payment } from './model/payment.entity';
import { PaymentRepository } from './repository/payment.repository';
import { TypeOrmPaymentRepository } from './repository/typeorm-payment.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, PaymentStatusLog]),
    TransactionModule,
  ],
  providers: [{ provide: PaymentRepository, useClass: TypeOrmPaymentRepository }],
})
export class PaymentProcessingModule {}
