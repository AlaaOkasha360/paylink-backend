import { Test } from '@nestjs/testing';

import { DI_TOKENS } from '../di/tokens';
import { EventBusModule } from './event-bus.module';
import { InMemoryDomainEventBus } from './in-memory-domain-event-bus';

describe('EventBusModule', () => {
  it('should provide InMemoryDomainEventBus through DOMAIN_EVENT_BUS', async () => {
    const module = await Test.createTestingModule({
      imports: [EventBusModule],
    }).compile();

    const eventBus = module.get(DI_TOKENS.DOMAIN_EVENT_BUS);

    expect(eventBus).toBeInstanceOf(InMemoryDomainEventBus);

    await module.close();
  });
});
