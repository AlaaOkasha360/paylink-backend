import { Inject, Injectable } from '@nestjs/common';

import { DomainEvent } from '../../../lib/event/domain-events';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { ConfigService } from '@nestjs/config';

import type {
  AccountContact,
  AccountContactPort,
} from '../../accounts-wallet/interface/account-contact.port';

import type { NotificationProvider } from '../interface/notification-provider.port';
import { NotificationRepository } from '../repository/notification.repository';
import { NotificationStatus } from '../enum/notification-status.enum';

import { paymentCompletedTemplate } from '../template/payment-completed.template';
import { paymentFailedTemplate } from '../template/payment-failed.template';
import { paymentUnknownTemplate } from '../template/payment-unknown.template';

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

  async handle(event: DomainEvent): Promise<void> {
    if (event.type === 'SettlementUploaded') {
      return;
    }

    // Retrieve contact information.
    let contact: AccountContact;

    try {
      contact = await this.accountContactPort.getContact(event.accountId);
    } catch (error: unknown) {
      const body = this.buildMessage(event, 'en');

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
    const body = this.buildMessage(event, locale);

    // Persist before sending.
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

      // Provider succeeded. Persist the result outside the catch.
      notification.attempts = attempt;
      notification.status = NotificationStatus.SENT;
      notification.lastError = null;

      await this.notificationRepository.save(notification);

      return;
    }

    // All provider attempts failed.
    notification.status = NotificationStatus.UNDELIVERED;

    await this.notificationRepository.save(notification);
  }

  private buildMessage(
    event: Exclude<DomainEvent, { type: 'SettlementUploaded' }>,
    locale: 'en' | 'ar',
  ): string {
    switch (event.type) {
      case 'PaymentCompleted':
        return paymentCompletedTemplate(event, locale);

      case 'PaymentFailed':
        return paymentFailedTemplate(event, locale);

      case 'PaymentUnknown':
        return paymentUnknownTemplate(event, locale);
    }
  }
}
