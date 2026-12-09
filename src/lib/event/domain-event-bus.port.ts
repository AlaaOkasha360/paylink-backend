import { DomainEvent, DomainEventName } from './domain-events';

export type DomainEventHandler<T extends DomainEvent = DomainEvent> = (
  event: T,
) => Promise<void> | void;

export interface DomainEventBus {
  publish(event: DomainEvent): Promise<void>;
  subscribe<T extends DomainEvent>(
    eventName: DomainEventName,
    handler: DomainEventHandler<T>,
  ): void;
}
