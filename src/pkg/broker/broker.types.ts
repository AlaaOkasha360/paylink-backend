import type {
  AmqpConnectionManager,
  ChannelWrapper,
} from 'amqp-connection-manager';

export type BrokerConnection = AmqpConnectionManager;

export type BrokerChannel = ChannelWrapper;
