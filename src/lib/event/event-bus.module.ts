import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { DI_TOKENS } from '../di/tokens';
import { InMemoryDomainEventBus } from './in-memory-domain-event-bus';
import type { DomainEventBus } from './domain-event-bus.port';
import { BrokerModule } from '../../pkg/broker/broker.module';
import { BROKER_TOKENS } from '../../pkg/broker/broker.constants';
import type { BrokerConnection } from '../../pkg/broker/broker.types';
import { RabbitMqDomainEventBus } from '../../pkg/broker/rabbitmq-domain-event-bus';

/**
 * Global: any module can inject DI_TOKENS.DOMAIN_EVENT_BUS without importing
 * this module. EVENT_BUS_DRIVER picks the implementation (like Laravel's
 * QUEUE_CONNECTION=sync|rabbitmq): 'memory' (default, tests) or 'rabbitmq'.
 */
@Global()
@Module({
  imports: [ConfigModule, BrokerModule],
  providers: [
    {
      provide: DI_TOKENS.DOMAIN_EVENT_BUS,
      inject: [ConfigService, BROKER_TOKENS.CONNECTION],
      useFactory: (
        config: ConfigService,
        connection: BrokerConnection | null,
      ): DomainEventBus => {
        const driver = config.get<string>('EVENT_BUS_DRIVER', 'memory');

        if (driver === 'memory') {
          return new InMemoryDomainEventBus();
        }

        if (driver === 'rabbitmq' && connection) {
          return new RabbitMqDomainEventBus(
            connection,
            Number(config.get('BROKER_PUBLISH_TIMEOUT_MS', 2000)),
          );
        }

        throw new Error(`Unsupported EVENT_BUS_DRIVER: ${driver}`);
      },
    },
  ],
  exports: [DI_TOKENS.DOMAIN_EVENT_BUS],
})
export class EventBusModule {}
