import { Controller, Get, NotFoundException, Param } from '@nestjs/common';

import { NotificationRepository } from '../repository/notification.repository';
import { NotificationResponseDto } from '../dto/notification-response.dto';

@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notificationRepository: NotificationRepository,
  ) {}

  @Get('payment/:reference')
  async getByPaymentReference(
    @Param('reference') reference: string,
  ): Promise<NotificationResponseDto[]> {
    const notifications =
      await this.notificationRepository.findByPaymentReference(reference);

    if (notifications.length === 0) {
      throw new NotFoundException('No notifications found for this payment');
    }

    return notifications.map((notification) =>
      NotificationResponseDto.fromEntity(notification),
    );
  }
}
