import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import {
  PaymentCompletedEvent,
  PaymentFailedEvent,
  PaymentUnknownEvent,
} from '../../../lib/event/domain-events';

import { DI_TOKENS } from '../../../lib/di/tokens';

import type {
  AccountContact,
  AccountContactPort,
} from '../../accounts-wallet/interface/account-contact.port';

import type { NotificationProvider } from '../interface/notification-provider.port';

import { NotificationRepository } from '../repository/notification.repository';
import { NotificationStatus } from '../enum/notification-status.enum';

type PaymentNotificationEvent =
  PaymentCompletedEvent | PaymentFailedEvent | PaymentUnknownEvent;

type NotificationTemplate<T extends PaymentNotificationEvent> = (
  event: T,
  locale: 'en' | 'ar',
) => string;

@Injectable()
export class NotificationService {
  constructor(
    private readonly notificationRepository: NotificationRepository,
    private readonly config: ConfigService,

    @Inject(DI_TOKENS.ACCOUNT_CONTACT_PORT)
    private readonly accountContactPort: AccountContactPort,

    @Inject(DI_TOKENS.NOTIFICATION_PROVIDER)
    private readonly smsProvider: NotificationProvider,
  ) {}

  async handle<T extends PaymentNotificationEvent>(
    event: T,
    template: NotificationTemplate<T>,
  ): Promise<void> {
    let contact: AccountContact;

    try {
      contact = await this.accountContactPort.getContact(event.accountId);
    } catch (error: unknown) {
      const body = template(event, 'en');

      const notification = this.notificationRepository.create({
        paymentReference: event.paymentReference,
        accountId: event.accountId,
        channel: 'SMS',
        recipient: null,
        locale: null,
        body,
        status: NotificationStatus.UNDELIVERED,
        attempts: 0,
        lastError: error instanceof Error ? error.message : String(error),
      });

      await this.notificationRepository.save(notification);
      return;
    }

    const recipient = contact.phone;
    const locale = contact.locale;
    const body = template(event, locale);

    const notification = this.notificationRepository.create({
      paymentReference: event.paymentReference,
      accountId: event.accountId,
      channel: 'SMS',
      recipient,
      locale,
      body,
      status: NotificationStatus.PENDING,
      attempts: 0,
      lastError: null,
    });

    await this.notificationRepository.save(notification);

    const maxAttempts = Math.max(
      1,
      this.config.get<number>('notifications.maxRetries', 3),
    );

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await this.smsProvider.send(recipient, {
          body,
          locale,
        });
      } catch (error: unknown) {
        notification.attempts = attempt;
        notification.lastError =
          error instanceof Error ? error.message : String(error);

        continue;
      }

      notification.attempts = attempt;
      notification.status = NotificationStatus.SENT;
      notification.lastError = null;

      await this.notificationRepository.save(notification);

      return;
    }

    notification.status = NotificationStatus.UNDELIVERED;

    await this.notificationRepository.save(notification);
  }
}
