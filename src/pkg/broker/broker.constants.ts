export const BROKER_EXCHANGE = 'paylink.events';

export const BROKER_TOKENS = {
  /** AmqpConnectionManager, or null when EVENT_BUS_DRIVER is not 'rabbitmq'. */
  CONNECTION: Symbol('BROKER_CONNECTION'),
};
