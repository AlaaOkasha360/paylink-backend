import { Injectable } from '@nestjs/common';
import {
  NotificationMessage,
  NotificationProvider,
} from '../../app/notifications/interface/notification-provider.port';

export interface SentSms {
  recipient: string;
  message: NotificationMessage;
}

@Injectable()
export class SmsNotificationProvider implements NotificationProvider {
  readonly channel = 'SMS' as const;

  readonly sentMessages: SentSms[] = [];

  private failing = false;

  setFailing(failing: boolean): void {
    this.failing = failing;
  }

  async send(recipient: string, message: NotificationMessage): Promise<void> {
    if (this.failing) {
      throw new Error('SMS provider is currently unavailable');
    }

    this.sentMessages.push({
      recipient,
      message,
    });
  }
}
