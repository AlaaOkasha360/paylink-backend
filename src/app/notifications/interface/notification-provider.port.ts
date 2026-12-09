export type NotificationChannel = 'SMS' | 'PUSH' | 'EMAIL';

export interface NotificationMessage {
  subject?: string;
  body: string;
  locale?: 'en' | 'ar';
}

export interface NotificationProvider {
  readonly channel: NotificationChannel;
  send(recipient: string, message: NotificationMessage): Promise<void>;
}
