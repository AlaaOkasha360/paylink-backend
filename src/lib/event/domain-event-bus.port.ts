import { DomainEvent, DomainEventName } from './domain-events';

export type DomainEventHandler<T extends DomainEvent = DomainEvent> = (
  event: T,
) => Promise<void> | void;

export interface DomainEventBus {
  /**
   * Publishes an event. Never throws: a broker outage must not fail the
   * business operation that raised the event (it is logged instead).
   */
  publish(event: DomainEvent): Promise<void>;

  /**
   * @param consumerName stable name of the subscribing module (for example
   *   'notifications'). With RabbitMQ it names the durable queue, so it must
   *   not change between restarts.
   */
  subscribe<T extends DomainEvent>(
    eventName: DomainEventName,
    handler: DomainEventHandler<T>,
    consumerName: string,
  ): void;
}
