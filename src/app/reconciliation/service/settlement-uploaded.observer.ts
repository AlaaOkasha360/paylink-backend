import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import { DI_TOKENS } from '../../../lib/di/tokens';
import type { DomainEventBus } from '../../../lib/event/domain-event-bus.port';
import type { SettlementUploadedEvent } from '../../../lib/event/domain-events';
import { ReconciliationService } from './reconciliation.service';

export const RECONCILIATION_CONSUMER = 'reconciliation';

/**
 * Broker/event-bus observer subscribing to SettlementUploaded so
 * Reconciliation runs over RabbitMQ (durable queue
 * paylink.reconciliation.SettlementUploaded) alongside Notifications.
 */
@Injectable()
export class SettlementUploadedObserver implements OnModuleInit {
  constructor(
    @Inject(DI_TOKENS.DOMAIN_EVENT_BUS)
    private readonly eventBus: DomainEventBus,
    private readonly reconciliationService: ReconciliationService,
  ) {}

  onModuleInit(): void {
    this.eventBus.subscribe<SettlementUploadedEvent>(
      'SettlementUploaded',
      async (event) => {
        await this.reconciliationService.handleSettlementUploaded(event);
      },
      RECONCILIATION_CONSUMER,
    );
  }
}
