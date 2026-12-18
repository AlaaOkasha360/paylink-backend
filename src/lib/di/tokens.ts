/**
 * Dependency Injection tokens for cross-module ports and infrastructure providers.
 *
 * Dependency rule: a feature module MUST NOT import another module's service,
 * repository, or model. Import only the target module's interface/ port and
 * inject it via its token declared here.
 */
export const DI_TOKENS = {
  WALLET_PORT: Symbol('WALLET_PORT'),
  FEE_CALCULATOR_PORT: Symbol('FEE_CALCULATOR_PORT'),
  AUDIT_PORT: Symbol('AUDIT_PORT'),
  FRAUD_CHECK_PORT: Symbol('FRAUD_CHECK_PORT'),
  PAYMENT_RESULT_PORT: Symbol('PAYMENT_RESULT_PORT'),
  BILLER_ADAPTER_FACTORY: Symbol('BILLER_ADAPTER_FACTORY'),
  DOMAIN_EVENT_BUS: Symbol('DOMAIN_EVENT_BUS'),
  NOTIFICATION_PROVIDERS: Symbol('NOTIFICATION_PROVIDERS'),
  CLOCK_PORT: Symbol('CLOCK_PORT'),
  ACCOUNT_CONTACT_PORT: Symbol('ACCOUNT_CONTACT_PORT'),
  ACCOUNT_PORT: Symbol('ACCOUNT_PORT'),
  BILLER_CATALOG_PORT: Symbol('BILLER_CATALOG_PORT'),
  UNKNOWN_PAYMENT_SCHEDULER: Symbol('UNKNOWN_PAYMENT_SCHEDULER'),
} as const;
