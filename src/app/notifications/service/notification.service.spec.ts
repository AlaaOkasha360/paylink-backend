import { ConfigService } from '@nestjs/config';

import { NotificationService } from './notification.service';

import { NotificationRepository } from '../repository/notification.repository';
import { NotificationEntity } from '../model/notification.entity';
import { NotificationStatus } from '../enum/notification-status.enum';

import { SmsNotificationProvider } from '../../../pkg/sms/sms-notification.provider';

import { AccountContactPort } from '../../accounts-wallet/interface/account-contact.port';

import {
  PaymentCompletedEvent,
  PaymentFailedEvent,
} from '../../../lib/event/domain-events';
import { paymentCompletedTemplate } from '../template/payment-completed.template';
import { paymentFailedTemplate } from '../template/payment-failed.template';

describe('NotificationService', () => {
  let service: NotificationService;
  let repository: jest.Mocked<NotificationRepository>;
  let contactPort: jest.Mocked<AccountContactPort>;
  let smsProvider: SmsNotificationProvider;
  let getContact: jest.Mock;
  let save: jest.Mock;

  const mockContact = {
    accountId: 'ACC-123',
    phone: '01012345678',
    locale: 'en' as const,
  };

  const completedEvent: PaymentCompletedEvent = {
    type: 'PaymentCompleted',
    paymentReference: 'PAY-123',
    accountId: 'ACC-123',
    billerCode: 'BILLER-1',
    billAmount: '100.00',
    serviceFee: '5.00',
    totalAmount: '105.00',
    occurredAt: '2026-12-15T10:00:00.000Z',
  };

  const failedEvent: PaymentFailedEvent = {
    type: 'PaymentFailed',
    paymentReference: 'PAY-456',
    accountId: 'ACC-123',
    billerCode: 'BILLER-1',
    totalAmount: '105.00',
    reason: 'Insufficient balance',
    occurredAt: '2026-12-15T10:00:00.000Z',
  };

  beforeEach(() => {
    const mockRepository = {
      create: jest.fn(
        (data: Partial<NotificationEntity>) =>
          ({ ...data }) as NotificationEntity,
      ),

      save: (save = jest.fn(
        async (notification: NotificationEntity) => notification,
      )),

      findByPaymentReference: jest.fn(),
    };

    repository =
      mockRepository as unknown as jest.Mocked<NotificationRepository>;

    contactPort = {
      getContact: (getContact = jest.fn().mockResolvedValue(mockContact)),
    } as unknown as jest.Mocked<AccountContactPort>;

    smsProvider = new SmsNotificationProvider();

    const config = { get: () => 3 } as unknown as ConfigService;

    service = new NotificationService(
      repository,
      config,
      contactPort,
      smsProvider,
    );
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('handle', () => {
    it('should send SMS when PaymentCompleted is received', async () => {
      await service.handle(completedEvent, paymentCompletedTemplate);

      expect(getContact).toHaveBeenCalledWith('ACC-123');

      expect(smsProvider.sentMessages).toHaveLength(1);

      expect(smsProvider.sentMessages[0]).toEqual({
        recipient: '01012345678',
        message: expect.objectContaining({
          locale: 'en',
        }),
      });

      expect(smsProvider.sentMessages[0].message.body).toContain('105.00');

      expect(smsProvider.sentMessages[0].message.body).toContain('PAY-123');

      const savedNotification =
        repository.save.mock.calls[repository.save.mock.calls.length - 1][0];

      expect(savedNotification.status).toBe(NotificationStatus.SENT);

      expect(savedNotification.attempts).toBe(1);
      expect(savedNotification.lastError).toBeNull();
    });

    it('should retry exactly 3 times and mark UNDELIVERED when provider fails', async () => {
      smsProvider.setFailing(true);

      await expect(
        service.handle(completedEvent, paymentCompletedTemplate),
      ).resolves.toBeUndefined();

      expect(smsProvider.sentMessages).toHaveLength(0);

      const savedNotification =
        repository.save.mock.calls[repository.save.mock.calls.length - 1][0];

      expect(savedNotification.status).toBe(NotificationStatus.UNDELIVERED);

      expect(savedNotification.attempts).toBe(3);

      expect(savedNotification.lastError).toBe(
        'SMS provider is currently unavailable',
      );

      // One initial PENDING save + one final UNDELIVERED save.
      expect(save).toHaveBeenCalledTimes(2);
    });

    it('should use Arabic template when contact locale is ar', async () => {
      contactPort.getContact.mockResolvedValue({
        ...mockContact,
        locale: 'ar',
      });

      await service.handle(completedEvent, paymentCompletedTemplate);

      expect(smsProvider.sentMessages).toHaveLength(1);

      const message = smsProvider.sentMessages[0].message;

      expect(message.locale).toBe('ar');
      expect(message.body).toContain('تم إتمام عملية الدفع بنجاح');
      expect(message.body).toContain('105.00');
      expect(message.body).toContain('PAY-123');
    });

    it('should include the failure reason in PaymentFailed notification', async () => {
      await service.handle(failedEvent, paymentFailedTemplate);

      expect(smsProvider.sentMessages).toHaveLength(1);

      const message = smsProvider.sentMessages[0].message;

      expect(message.body).toContain('Insufficient balance');
      expect(message.body).toContain('PAY-456');
    });

    it('should store UNDELIVERED when contact lookup fails', async () => {
      contactPort.getContact.mockRejectedValue(
        new Error('Account contact not found'),
      );

      await expect(
        service.handle(completedEvent, paymentCompletedTemplate),
      ).resolves.toBeUndefined();

      expect(smsProvider.sentMessages).toHaveLength(0);

      const savedNotification = repository.save.mock.calls[0][0];

      expect(savedNotification.status).toBe(NotificationStatus.UNDELIVERED);

      expect(savedNotification.attempts).toBe(0);
      expect(savedNotification.recipient).toBeNull();
      expect(savedNotification.locale).toBeNull();

      expect(savedNotification.lastError).toBe('Account contact not found');

      expect(save).toHaveBeenCalledTimes(1);
    });
  });
});
