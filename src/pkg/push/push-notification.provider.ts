import { Injectable } from '@nestjs/common';
import {
  NotificationMessage,
  NotificationProvider,
} from '../../app/notifications/interface/notification-provider.port';

export interface SentPush {
  recipient: string;
  message: NotificationMessage;
}

@Injectable()
export class PushNotificationProvider implements NotificationProvider {
  readonly channel = 'PUSH' as const;

  readonly sentMessages: SentPush[] = [];

  private failing = false;

  setFailing(failing: boolean): void {
    this.failing = failing;
  }

  async send(recipient: string, message: NotificationMessage): Promise<void> {
    if (this.failing) {
      throw new Error('Push provider is currently unavailable');
    }

    this.sentMessages.push({
      recipient,
      message,
    });
  }
}
