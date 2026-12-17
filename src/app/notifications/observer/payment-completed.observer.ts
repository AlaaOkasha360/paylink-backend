import { Inject, Injectable, OnModuleInit } from '@nestjs/common';

import { DI_TOKENS } from '../../../lib/di/tokens';
import type { DomainEventBus } from '../../../lib/event/domain-event-bus.port';
import type { PaymentCompletedEvent } from '../../../lib/event/domain-events';

import { NotificationService } from '../service/notification.service';
import { NOTIFICATIONS_CONSUMER } from './consumer-name';
import { paymentCompletedTemplate } from '../template/payment-completed.template';

@Injectable()
export class PaymentCompletedObserver implements OnModuleInit {
  constructor(
    @Inject(DI_TOKENS.DOMAIN_EVENT_BUS)
    private readonly eventBus: DomainEventBus,

    private readonly notificationService: NotificationService,
  ) {}

  onModuleInit(): void {
    this.eventBus.subscribe<PaymentCompletedEvent>(
      'PaymentCompleted',
      (event) =>
        this.notificationService.handle(event, paymentCompletedTemplate),
      NOTIFICATIONS_CONSUMER,
    );
  }
}
