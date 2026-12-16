import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { loadPayLinkConfig } from './lib/config/app.config';
import { HealthModule } from './app/health/health.module';
import { AccountsWalletModule } from './app/accounts-wallet/accounts-wallet.module';
import { BillerCatalogModule } from './app/biller-catalog/biller-catalog.module';
import { FeesCommissionsModule } from './app/fees-commissions/fees-commissions.module';
import { AuditModule } from './app/audit/audit.module';
import { ReconciliationModule } from './app/reconciliation/reconciliation.module';
import { PaymentProcessingModule } from './app/payment-processing/payment-processing.module';
import { FraudChecksModule } from './app/fraud-checks/fraud-checks.module';
import { BillerIntegrationModule } from './app/biller-integration/biller-integration.module';
import { NotificationsModule } from './app/notifications/notifications.module';
import { EventBusModule } from './lib/event/event-bus.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [loadPayLinkConfig],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres' as const,
        host: configService.get<string>('DB_HOST'),
        port: configService.get<number>('DB_PORT', 5432),
        username: configService.get<string>('DB_USERNAME'),
        password: configService.get<string>('DB_PASSWORD'),
        database: configService.get<string>('DB_DATABASE'),
        autoLoadEntities: true,
        synchronize: false,
      }),
    }),
    HealthModule,
    AccountsWalletModule,
    BillerCatalogModule,
    FeesCommissionsModule,
    AuditModule,
    ReconciliationModule,
    PaymentProcessingModule,
    FraudChecksModule,
    BillerIntegrationModule,
    NotificationsModule,
    EventBusModule,
  ],
})
export class AppModule {}
