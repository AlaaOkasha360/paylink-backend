import { PaymentCompletedObserver } from './payment-completed.observer';

import type { DomainEventBus } from '../../../lib/event/domain-event-bus.port';
import type { PaymentCompletedEvent } from '../../../lib/event/domain-events';

import { NotificationService } from '../service/notification.service';
import { paymentCompletedTemplate } from '../template/payment-completed.template';

describe('PaymentCompletedObserver', () => {
  let observer: PaymentCompletedObserver;

  let eventBus: jest.Mocked<DomainEventBus>;
  let notificationService: jest.Mocked<NotificationService>;
  let subscribe: jest.Mock;
  let handle: jest.Mock;

  beforeEach(() => {
    eventBus = {
      publish: jest.fn(),
      subscribe: (subscribe = jest.fn()),
    };

    notificationService = {
      handle: (handle = jest.fn().mockResolvedValue(undefined)),
    } as unknown as jest.Mocked<NotificationService>;

    observer = new PaymentCompletedObserver(eventBus, notificationService);
  });

  it('should subscribe to PaymentCompleted on module initialization', () => {
    observer.onModuleInit();

    expect(subscribe).toHaveBeenCalledWith(
      'PaymentCompleted',
      expect.any(Function),
      'notifications',
    );
  });

  it('should delegate the event to NotificationService', async () => {
    observer.onModuleInit();

    const subscribeCall = subscribe.mock.calls[0];

    const handler = subscribeCall[1] as (
      event: PaymentCompletedEvent,
    ) => Promise<void>;

    const event: PaymentCompletedEvent = {
      type: 'PaymentCompleted',
      paymentReference: 'PAY-001',
      accountId: 'ACC-001',
      billerCode: 'BILLER-001',
      billAmount: '100.00',
      serviceFee: '5.00',
      totalAmount: '105.00',
      occurredAt: new Date().toISOString(),
    };

    await handler(event);

    expect(handle).toHaveBeenCalledWith(event, paymentCompletedTemplate);
  });
});
