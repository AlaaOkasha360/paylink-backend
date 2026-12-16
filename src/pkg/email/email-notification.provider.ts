import { Injectable } from '@nestjs/common';
import {
  NotificationMessage,
  NotificationProvider,
} from '../../app/notifications/interface/notification-provider.port';

export interface SentEmail {
  recipient: string;
  message: NotificationMessage;
}

@Injectable()
export class EmailNotificationProvider implements NotificationProvider {
  readonly channel = 'EMAIL' as const;

  readonly sentMessages: SentEmail[] = [];

  private failing = false;

  setFailing(failing: boolean): void {
    this.failing = failing;
  }

  async send(recipient: string, message: NotificationMessage): Promise<void> {
    if (this.failing) {
      throw new Error('Email provider is currently unavailable');
    }

    this.sentMessages.push({
      recipient,
      message,
    });
  }
}
