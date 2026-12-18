/**
 * Hard case 5 (brief section 2.7): the SMS provider is down when a payment
 * completes. The payment flow must not fail; the SMS is retried and then the
 * notification is marked UNDELIVERED.
 *
 * Module-level version: publishes PaymentCompleted on the real in-memory event
 * bus and lets the real observer and NotificationService handle it. Only the
 * database repository and the accounts contact port are faked.
 */
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';

import { DI_TOKENS } from '../../src/lib/di/tokens';
import { EventBusModule } from '../../src/lib/event/event-bus.module';
import type { DomainEventBus } from '../../src/lib/event/domain-event-bus.port';
import type { PaymentCompletedEvent } from '../../src/lib/event/domain-events';
import { PaymentCompletedObserver } from '../../src/app/notifications/observer/payment-completed.observer';
import { NotificationService } from '../../src/app/notifications/service/notification.service';
import { NotificationRepository } from '../../src/app/notifications/repository/notification.repository';
import type { NotificationEntity } from '../../src/app/notifications/model/notification.entity';
import { NotificationStatus } from '../../src/app/notifications/enum/notification-status.enum';
import { PushNotificationProvider } from '../../src/pkg/push/push-notification.provider';
import { SmsNotificationProvider } from '../../src/pkg/sms/sms-notification.provider';

const flushAsync = () => new Promise((resolve) => setImmediate(resolve));

describe('Hard case 5: SMS provider down at payment completion', () => {
  let moduleRef: TestingModule;
  let eventBus: DomainEventBus;
  let sms: SmsNotificationProvider;
  let push: PushNotificationProvider;
  const saved: NotificationEntity[] = [];

  const event: PaymentCompletedEvent = {
    type: 'PaymentCompleted',
    paymentReference: 'PAY-HC5',
    accountId: '00000000-0000-0000-0000-000000000005',
    billerCode: 'ELECTROCO',
    billAmount: '100.00',
    serviceFee: '2.50',
    totalAmount: '102.50',
    occurredAt: '2026-12-16T10:00:00.000Z',
  };

  beforeEach(async () => {
    saved.length = 0;

    moduleRef = await Test.createTestingModule({
      imports: [EventBusModule],
      providers: [
        NotificationService,
        PaymentCompletedObserver,
        SmsNotificationProvider,
        PushNotificationProvider,
        {
          provide: DI_TOKENS.NOTIFICATION_PROVIDERS,
          inject: [SmsNotificationProvider, PushNotificationProvider],
          useFactory: (...providers: unknown[]) => providers,
        },
        {
          provide: NotificationRepository,
          useValue: {
            create: (data: Partial<NotificationEntity>) =>
              ({ ...data }) as NotificationEntity,
            save: (n: NotificationEntity) => {
              saved.push({ ...n });
              return Promise.resolve(n);
            },
          },
        },
        {
          provide: DI_TOKENS.ACCOUNT_CONTACT_PORT,
          useValue: {
            getContact: (accountId: string) =>
              Promise.resolve({
                accountId,
                phone: '01000000005',
                locale: 'en',
              }),
          },
        },
        { provide: ConfigService, useValue: { get: () => 3 } },
      ],
    }).compile();

    await moduleRef.init(); // runs onModuleInit, so the observer subscribes

    eventBus = moduleRef.get<DomainEventBus>(DI_TOKENS.DOMAIN_EVENT_BUS);
    sms = moduleRef.get(SmsNotificationProvider);
    push = moduleRef.get(PushNotificationProvider);
  });

  afterEach(() => moduleRef.close());

  const last = (channel: string) =>
    saved.filter((n) => n.channel === channel).at(-1);

  it('publishing does not fail, SMS is retried 3 times, then UNDELIVERED; push still arrives', async () => {
    sms.setFailing(true);

    await expect(eventBus.publish(event)).resolves.toBeUndefined();
    await flushAsync();

    expect(sms.sentMessages).toHaveLength(0);
    expect(saved[0].status).toBe(NotificationStatus.PENDING);
    expect(last('SMS')?.status).toBe(NotificationStatus.UNDELIVERED);
    expect(last('SMS')?.attempts).toBe(3);
    expect(last('SMS')?.lastError).toBe('SMS provider is currently unavailable');

    expect(push.sentMessages).toHaveLength(1);
    expect(last('PUSH')?.status).toBe(NotificationStatus.SENT);
  });

  it('when the provider is up, the SMS is sent once and marked SENT', async () => {
    await eventBus.publish(event);
    await flushAsync();

    expect(sms.sentMessages).toHaveLength(1);
    expect(sms.sentMessages[0].recipient).toBe('01000000005');
    expect(last('SMS')?.status).toBe(NotificationStatus.SENT);
  });
});
