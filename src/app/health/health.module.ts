import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';

import { BrokerModule } from '../../pkg/broker/broker.module';
import { HealthController } from './controller/health.controller';
import { BrokerHealthIndicator } from './indicator/broker.health-indicator';

@Module({
  imports: [TerminusModule, BrokerModule],
  controllers: [HealthController],
  providers: [BrokerHealthIndicator],
})
export class HealthModule {}
