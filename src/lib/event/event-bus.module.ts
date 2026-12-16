import { Global, Module } from '@nestjs/common';

import { DI_TOKENS } from '../di/tokens';
import { InMemoryDomainEventBus } from './in-memory-domain-event-bus';

@Global()
@Module({
  providers: [
    {
      provide: DI_TOKENS.DOMAIN_EVENT_BUS,
      useClass: InMemoryDomainEventBus,
    },
  ],
  exports: [DI_TOKENS.DOMAIN_EVENT_BUS],
})
export class EventBusModule {}
