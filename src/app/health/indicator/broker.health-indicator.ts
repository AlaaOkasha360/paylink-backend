import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';

import { BROKER_TOKENS } from '../../../pkg/broker/broker.constants';
import type { BrokerConnection } from '../../../pkg/broker/broker.types';

@Injectable()
export class BrokerHealthIndicator {
  constructor(
    private readonly healthIndicatorService: HealthIndicatorService,

    @Inject(BROKER_TOKENS.CONNECTION)
    private readonly connection: BrokerConnection | null,
  ) {}

  isHealthy() {
    const indicator = this.healthIndicatorService.check('broker');

    if (!this.connection) {
      return indicator.up({ driver: 'memory' });
    }

    if (!this.connection.isConnected()) {
      return indicator.down({ driver: 'rabbitmq', message: 'disconnected' });
    }

    return indicator.up({ driver: 'rabbitmq' });
  }
}
