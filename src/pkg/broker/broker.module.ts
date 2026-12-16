import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { connect } from 'amqp-connection-manager';

import { BROKER_TOKENS } from './broker.constants';
import type { BrokerConnection } from './broker.types';

/**
 * Provides the RabbitMQ connection only when EVENT_BUS_DRIVER=rabbitmq.
 * With the default 'memory' driver (unit tests, CI) nothing connects and the
 * token resolves to null, so no broker is needed.
 */
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: BROKER_TOKENS.CONNECTION,
      inject: [ConfigService],
      useFactory: (config: ConfigService): BrokerConnection | null => {
        if (config.get<string>('EVENT_BUS_DRIVER', 'memory') !== 'rabbitmq') {
          return null;
        }

        const logger = new Logger('RabbitMQ');
        const url = config.getOrThrow<string>('BROKER_URL');

        const connection = connect([url], {
          heartbeatIntervalInSeconds: 10,
          reconnectTimeInSeconds: 5,
        });

        connection.on('connect', () => logger.log('Connected'));
        connection.on('disconnect', ({ err }) =>
          logger.warn(`Disconnected, will reconnect: ${err?.message ?? ''}`),
        );

        return connection;
      },
    },
  ],
  exports: [BROKER_TOKENS.CONNECTION],
})
export class BrokerModule {}
