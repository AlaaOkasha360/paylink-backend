import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { DI_TOKENS } from '../../lib/di/tokens';

import { NotificationEntity } from './model/notification.entity';
import { NotificationRepository } from './repository/notification.repository';
import { NotificationService } from './service/notification.service';
import { NotificationsController } from './controller/notifications.controller';

import { SmsNotificationProvider } from '../../pkg/sms/sms-notification.provider';
import { PushNotificationProvider } from '../../pkg/push/push-notification.provider';
import { EmailNotificationProvider } from '../../pkg/email/email-notification.provider';

import { AccountsWalletModule } from '../accounts-wallet/accounts-wallet.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([NotificationEntity]),
    AccountsWalletModule,
  ],

  controllers: [NotificationsController],

  providers: [
    NotificationRepository,
    NotificationService,

    SmsNotificationProvider,
    PushNotificationProvider,
    EmailNotificationProvider,

    {
      provide: DI_TOKENS.NOTIFICATION_PROVIDER,
      useExisting: SmsNotificationProvider,
    },
  ],
})
export class NotificationsModule {}
