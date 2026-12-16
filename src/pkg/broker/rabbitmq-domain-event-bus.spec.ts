import { Logger } from '@nestjs/common';
import type { ConsumeMessage } from 'amqplib';

import type { PaymentCompletedEvent } from '../../lib/event/domain-events';
import { BROKER_EXCHANGE } from './broker.constants';
import type { BrokerConnection } from './broker.types';
import { RabbitMqDomainEventBus } from './rabbitmq-domain-event-bus';

type SetupFn = (channel: unknown) => Promise<void>;
type ConsumeFn = (message: ConsumeMessage | null) => void;

const flushAsync = () => new Promise((resolve) => setImmediate(resolve));

describe('RabbitMqDomainEventBus', () => {
  const event: PaymentCompletedEvent = {
    type: 'PaymentCompleted',
    paymentReference: 'PAY-001',
    accountId: '00000000-0000-0000-0000-000000000001',
    billerCode: 'ELECTROCO',
    billAmount: '100.00',
    serviceFee: '2.50',
    totalAmount: '102.50',
    occurredAt: '2026-12-16T10:00:00.000Z',
  };

  let publish: jest.Mock;
  let setups: SetupFn[];
  let bus: RabbitMqDomainEventBus;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    publish = jest.fn().mockResolvedValue(true);
    setups = [];

    const connection = {
      createChannel: jest.fn((options: { setup: SetupFn }) => {
        setups.push(options.setup);
        return {
          publish,
          close: jest.fn().mockResolvedValue(undefined),
          on: jest.fn(),
        };
      }),
      close: jest.fn().mockResolvedValue(undefined),
    } as unknown as BrokerConnection;

    bus = new RabbitMqDomainEventBus(connection, 1500);
  });

  afterEach(() => jest.restoreAllMocks());

  /** Runs the consumer channel's setup against a fake raw amqplib channel. */
  async function subscribeAndCapture(handler: jest.Mock) {
    bus.subscribe('PaymentCompleted', handler, 'notifications');

    let consume: ConsumeFn | undefined;
    const raw = {
      assertExchange: jest.fn().mockResolvedValue(undefined),
      assertQueue: jest.fn().mockResolvedValue(undefined),
      bindQueue: jest.fn().mockResolvedValue(undefined),
      prefetch: jest.fn().mockResolvedValue(undefined),
      consume: jest.fn((_queue: string, fn: ConsumeFn) => {
        consume = fn;
        return Promise.resolve({ consumerTag: 'tag-1' });
      }),
      ack: jest.fn(),
      nack: jest.fn(),
    };

    // setups[0] is the publisher channel, setups[1] the consumer channel.
    await setups[1](raw);

    const message = {
      content: Buffer.from(JSON.stringify(event)),
    } as ConsumeMessage;

    return { raw, deliver: () => consume?.(message), message };
  }

  it('publishes a persistent JSON message routed by the event type', async () => {
    await bus.publish(event);

    expect(publish).toHaveBeenCalledWith(
      BROKER_EXCHANGE,
      'PaymentCompleted',
      expect.any(Buffer),
      expect.objectContaining({
        persistent: true,
        contentType: 'application/json',
        timeout: 1500,
      }),
    );
    const body = (publish.mock.calls[0] as unknown[])[2] as Buffer;
    expect(JSON.parse(body.toString())).toEqual(event);
  });

  it('does not throw when the broker is down (publish times out)', async () => {
    publish.mockRejectedValue(new Error('timeout'));

    await expect(bus.publish(event)).resolves.toBeUndefined();
  });

  it('declares a stable durable queue per consumer and binds it to the event type', async () => {
    const { raw } = await subscribeAndCapture(jest.fn());

    expect(raw.assertQueue).toHaveBeenCalledWith(
      'paylink.notifications.PaymentCompleted',
      { durable: true },
    );
    expect(raw.bindQueue).toHaveBeenCalledWith(
      'paylink.notifications.PaymentCompleted',
      BROKER_EXCHANGE,
      'PaymentCompleted',
    );
  });

  it('acks the message after the handler succeeds', async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    const { raw, deliver, message } = await subscribeAndCapture(handler);

    deliver();
    await flushAsync();

    expect(handler).toHaveBeenCalledWith(event);
    expect(raw.ack).toHaveBeenCalledWith(message);
    expect(raw.nack).not.toHaveBeenCalled();
  });

  it('nacks without requeue when the handler fails, and does not crash', async () => {
    const handler = jest.fn().mockRejectedValue(new Error('boom'));
    const { raw, deliver, message } = await subscribeAndCapture(handler);

    deliver();
    await flushAsync();

    expect(raw.nack).toHaveBeenCalledWith(message, false, false);
    expect(raw.ack).not.toHaveBeenCalled();
  });
});
