import { Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Channel, ConfirmChannel, ConsumeMessage } from 'amqplib';
import { randomUUID } from 'node:crypto';

import type {
  DomainEvent,
  DomainEventName,
} from '../../lib/event/domain-events';
import type {
  DomainEventBus,
  DomainEventHandler,
} from '../../lib/event/domain-event-bus.port';

import { BROKER_EXCHANGE } from './broker.constants';
import type { BrokerChannel, BrokerConnection } from './broker.types';

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * DomainEventBus over RabbitMQ: one durable topic exchange, routing key =
 * event type, one durable queue per (consumer, event) so every subscribing
 * module gets its own copy. Created by EventBusModule when
 * EVENT_BUS_DRIVER=rabbitmq.
 */
export class RabbitMqDomainEventBus
  implements DomainEventBus, OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(RabbitMqDomainEventBus.name);

  private readonly consumers: BrokerChannel[] = [];

  private readonly publisher: BrokerChannel;

  constructor(
    private readonly connection: BrokerConnection,
    private readonly publishTimeoutMs = 2000,
  ) {
    this.publisher = this.connection.createChannel({
      name: 'paylink-event-publisher',
      confirm: true,
      setup: (channel: ConfirmChannel) =>
        channel
          .assertExchange(BROKER_EXCHANGE, 'topic', { durable: true })
          .then(() => undefined),
    });
  }

  onModuleInit(): void {
    this.logger.log(`Using RabbitMQ exchange "${BROKER_EXCHANGE}"`);
  }

  async publish(event: DomainEvent): Promise<void> {
    try {
      await this.publisher.publish(
        BROKER_EXCHANGE,
        event.type,
        Buffer.from(JSON.stringify(event)),
        {
          persistent: true,
          contentType: 'application/json',
          type: event.type,
          messageId: randomUUID(),
          timestamp: Date.now(),
          timeout: this.publishTimeoutMs,
        },
      );
    } catch (error: unknown) {
      // Never fail the business operation because the broker is down.
      this.logger.error(
        `Could not publish "${event.type}": ${errorMessage(error)}`,
      );
    }
  }

  subscribe<T extends DomainEvent>(
    eventName: DomainEventName,
    handler: DomainEventHandler<T>,
    consumerName: string,
  ): void {
    const queueName = `paylink.${this.sanitize(consumerName)}.${eventName}`;

    const channel = this.connection.createChannel({
      name: `consumer:${queueName}`,
      setup: async (raw: Channel) => {
        await raw.assertExchange(BROKER_EXCHANGE, 'topic', { durable: true });
        await raw.assertQueue(queueName, { durable: true });
        await raw.bindQueue(queueName, BROKER_EXCHANGE, eventName);
        await raw.prefetch(10);
        await raw.consume(
          queueName,
          (message) =>
            void this.handleMessage(raw, message, handler, queueName),
          { noAck: false },
        );
      },
    });

    channel.on('error', (error: unknown) => {
      this.logger.error(
        `Consumer channel error (${queueName}): ${errorMessage(error)}`,
      );
    });

    this.consumers.push(channel);
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.allSettled(this.consumers.map((channel) => channel.close()));
    await this.publisher.close();
    await this.connection.close();
  }

  private async handleMessage<T extends DomainEvent>(
    raw: Channel,
    message: ConsumeMessage | null,
    handler: DomainEventHandler<T>,
    queueName: string,
  ): Promise<void> {
    if (!message) {
      return;
    }

    try {
      const event = JSON.parse(message.content.toString('utf8')) as T;
      await handler(event);
      raw.ack(message);
    } catch (error: unknown) {
      this.logger.error(
        `Handler failed on "${queueName}": ${errorMessage(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      // Drop instead of requeueing, so a bad message cannot loop forever.
      raw.nack(message, false, false);
    }
  }

  private sanitize(value: string): string {
    return value.replace(/[^a-zA-Z0-9_-]/g, '_');
  }
}
