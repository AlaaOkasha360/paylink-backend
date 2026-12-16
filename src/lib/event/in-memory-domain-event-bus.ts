import { Injectable, Logger } from '@nestjs/common';

import { DomainEvent, DomainEventName } from './domain-events';

import { DomainEventBus, DomainEventHandler } from './domain-event-bus.port';

@Injectable()
export class InMemoryDomainEventBus implements DomainEventBus {
  private readonly logger = new Logger(InMemoryDomainEventBus.name);

  private readonly handlers = new Map<
    DomainEventName,
    Set<DomainEventHandler>
  >();

  subscribe<T extends DomainEvent>(
    eventName: DomainEventName,
    handler: DomainEventHandler<T>,
    _consumerName: string,
  ): void {
    const eventHandlers = this.handlers.get(eventName) ?? new Set();

    eventHandlers.add(handler as DomainEventHandler);

    this.handlers.set(eventName, eventHandlers);
  }

  async publish(event: DomainEvent): Promise<void> {
    const eventHandlers = this.handlers.get(event.type);

    if (!eventHandlers?.size) {
      return;
    }

    for (const handler of eventHandlers) {
      void Promise.resolve()
        .then(() => handler(event))
        .catch((error: unknown) => {
          this.logger.error(
            `Handler failed for event "${event.type}": ${
              error instanceof Error ? error.message : String(error)
            }`,
            error instanceof Error ? error.stack : undefined,
          );
        });
    }
  }
}
