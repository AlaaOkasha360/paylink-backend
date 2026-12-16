import { NotificationEntity } from '../model/notification.entity';
import { NotificationStatus } from '../enum/notification-status.enum';
import { NotificationChannel } from '../interface/notification-provider.port';

export class NotificationResponseDto {
  id: string;
  paymentReference: string;
  accountId: string;
  channel: NotificationChannel;
  recipient: string | null;
  locale: 'en' | 'ar' | null;
  body: string;
  status: NotificationStatus;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;

  static fromEntity(entity: NotificationEntity): NotificationResponseDto {
    const dto = new NotificationResponseDto();

    dto.id = entity.id;
    dto.paymentReference = entity.paymentReference;
    dto.accountId = entity.accountId;
    dto.channel = entity.channel;
    dto.recipient = entity.recipient;
    dto.locale = entity.locale;
    dto.body = entity.body;
    dto.status = entity.status;
    dto.attempts = entity.attempts;
    dto.lastError = entity.lastError;
    dto.createdAt = entity.createdAt;
    dto.updatedAt = entity.updatedAt;

    return dto;
  }
}
