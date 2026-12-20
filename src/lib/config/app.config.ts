export interface PayLinkConfig {
  app: {
    env: string;
    port: number;
  };
  limits: {
    basicDailyLimitEgp: string;
    verifiedDailyLimitEgp: string;
    minSinglePaymentEgp: string;
    maxSinglePaymentEgp: string;
    velocityMaxPayments: number;
    velocityWindowSeconds: number;
    velocityBlockMinutes: number;
  };
  fees: {
    utilityFixedFeeEgp: string;
    mobilePercentageRate: string;
    mobileMinimumFeeEgp: string;
    internetTierThresholdEgp: string;
    internetTierLowFeeEgp: string;
    internetTierHighFeeEgp: string;
    agentCommissionRate: string;
  };
  billers: {
    timeoutSeconds: number;
    unknownRetryIntervalsMinutes: number[];
    electrocoUrl: string;
    electrocoApiVersion: 'v1' | 'v2';
    electrocoSigningSecret: string;
    aquacoUrl: string;
    topupnetUrl: string;
    netcoUrl: string;
  };
  notifications: {
    maxRetries: number;
  };
  broker: {
    url: string;
  };
}

export const loadPayLinkConfig = (): PayLinkConfig => ({
  app: {
    env: process.env.APP_ENV ?? 'development',
    port: Number(process.env.APP_PORT ?? 3000),
  },
  limits: {
    basicDailyLimitEgp: process.env.BASIC_DAILY_LIMIT_EGP ?? '5000.00',
    verifiedDailyLimitEgp: process.env.VERIFIED_DAILY_LIMIT_EGP ?? '30000.00',
    minSinglePaymentEgp: process.env.MIN_SINGLE_PAYMENT_EGP ?? '5.00',
    maxSinglePaymentEgp: process.env.MAX_SINGLE_PAYMENT_EGP ?? '10000.00',
    velocityMaxPayments: Number(process.env.VELOCITY_MAX_PAYMENTS ?? 5),
    velocityWindowSeconds: Number(process.env.VELOCITY_WINDOW_SECONDS ?? 60),
    velocityBlockMinutes: Number(process.env.VELOCITY_BLOCK_MINUTES ?? 10),
  },
  fees: {
    utilityFixedFeeEgp: process.env.UTILITY_FIXED_FEE_EGP ?? '2.50',
    mobilePercentageRate: process.env.MOBILE_FEE_PERCENTAGE_RATE ?? '0.015',
    mobileMinimumFeeEgp: process.env.MOBILE_FEE_MINIMUM_EGP ?? '1.00',
    internetTierThresholdEgp:
      process.env.INTERNET_TIER_THRESHOLD_EGP ?? '200.00',
    internetTierLowFeeEgp: process.env.INTERNET_TIER_LOW_FEE_EGP ?? '2.00',
    internetTierHighFeeEgp: process.env.INTERNET_TIER_HIGH_FEE_EGP ?? '4.00',
    agentCommissionRate: process.env.AGENT_COMMISSION_RATE ?? '0.40',
  },
  billers: {
    timeoutSeconds: Number(process.env.BILLER_TIMEOUT_SECONDS ?? 10),
    unknownRetryIntervalsMinutes: (
      process.env.UNKNOWN_RETRY_INTERVALS_MINUTES ?? '1,5,15'
    )
      .split(',')
      .map((value) => Number(value.trim())),
    electrocoUrl: process.env.ELECTROCO_URL ?? 'http://electroco:4001',
    electrocoApiVersion:
      process.env.ELECTROCO_API_VERSION === 'v2' ? 'v2' : 'v1',
    electrocoSigningSecret:
      process.env.ELECTROCO_SIGNING_SECRET ?? 'dev_electroco_secret',
    aquacoUrl: process.env.AQUACO_URL ?? 'http://aquaco:4002',
    topupnetUrl: process.env.TOPUPNET_URL ?? 'http://topupnet:4003',
    netcoUrl: process.env.NETCO_URL ?? 'http://netco:4004',
  },
  notifications: {
    maxRetries: Number(process.env.NOTIFICATION_MAX_RETRIES ?? 3),
  },
  broker: {
    url: process.env.BROKER_URL ?? 'amqp://paylink:change_me@broker:5672',
  },
});
