import { InMemoryDomainEventBus } from './in-memory-domain-event-bus';

import type { PaymentCompletedEvent } from './domain-events';

describe('InMemoryDomainEventBus', () => {
  let eventBus: InMemoryDomainEventBus;

  const event: PaymentCompletedEvent = {
    type: 'PaymentCompleted',
    paymentReference: 'PAY-001',
    accountId: 'ACC-001',
    billerCode: 'BILLER-001',
    billAmount: '100.00',
    serviceFee: '5.00',
    totalAmount: '105.00',
    occurredAt: new Date().toISOString(),
  };

  beforeEach(() => {
    eventBus = new InMemoryDomainEventBus();
  });

  it('should execute other handlers when one handler fails', async () => {
    const failingHandler = jest.fn(async () => {
      throw new Error('Handler failure');
    });

    const successfulHandler = jest.fn();

    eventBus.subscribe<PaymentCompletedEvent>(
      'PaymentCompleted',
      failingHandler,
      'test',
    );

    eventBus.subscribe<PaymentCompletedEvent>(
      'PaymentCompleted',
      successfulHandler,
      'test',
    );

    await expect(eventBus.publish(event)).resolves.toBeUndefined();

    // Allow the scheduled handler microtasks to execute.
    await Promise.resolve();
    await Promise.resolve();

    expect(failingHandler).toHaveBeenCalledWith(event);
    expect(successfulHandler).toHaveBeenCalledWith(event);
  });

  it('should not wait for slow handlers', async () => {
    let resolveHandler!: () => void;

    const slowHandler = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveHandler = resolve;
        }),
    );

    eventBus.subscribe<PaymentCompletedEvent>(
      'PaymentCompleted',
      slowHandler,
      'test',
    );

    await eventBus.publish(event);

    // The handler has not completed, but publish has resolved.
    await Promise.resolve();

    expect(slowHandler).toHaveBeenCalledWith(event);

    resolveHandler();

    await Promise.resolve();
  });

  it('should not execute handlers for different event types', async () => {
    const handler = jest.fn();

    eventBus.subscribe<PaymentCompletedEvent>(
      'PaymentCompleted',
      handler,
      'test',
    );

    await eventBus.publish({
      type: 'PaymentUnknown',
      paymentReference: 'PAY-002',
      accountId: 'ACC-001',
      billerCode: 'BILLER-001',
      totalAmount: '100.00',
      occurredAt: new Date().toISOString(),
    });

    // Handlers run asynchronously: let any scheduled handler run first.
    await new Promise((resolve) => setImmediate(resolve));

    expect(handler).not.toHaveBeenCalled();
  });
});
