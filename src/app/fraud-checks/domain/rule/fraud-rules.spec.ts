import { Money } from '../../../../lib/utils/money';
import type { FraudCheckRequest } from '../../interface/fraud-checks.port';
import { AmountRule } from './amount.rule';
import { BlockedAccountRule } from './blocked-account.rule';
import { DailyLimitRule } from './daily-limit.rule';
import { VelocityRule } from './velocity.rule';

const money = (value: string) => Money.fromDecimalString(value);

function request(
  over: { status?: 'ACTIVE' | 'BLOCKED'; bill?: string; spentToday?: string; inWindow?: number } = {},
): FraudCheckRequest {
  return {
    account: { accountId: 'a1', verificationLevel: 'BASIC', status: over.status ?? 'ACTIVE' },
    billAmount: money(over.bill ?? '100.00'),
    totalAmount: money(over.bill ?? '100.00'),
    activity: {
      spentToday: money(over.spentToday ?? '0.00'),
      paymentsInWindow: over.inWindow ?? 0,
      velocityBlockedAt: null,
    },
  };
}

describe('each fraud rule on its own', () => {
  it('BlockedAccountRule', () => {
    const rule = new BlockedAccountRule();

    expect(rule.handle(request())).toBeNull();
    expect(rule.handle(request({ status: 'BLOCKED' }))).toBe('ACCOUNT_BLOCKED');
  });

  it('AmountRule', () => {
    const rule = new AmountRule(money('5.00'), money('10000.00'));

    expect(rule.handle(request())).toBeNull();
    expect(rule.handle(request({ bill: '4.99' }))).toBe('SINGLE_PAYMENT_BELOW_MINIMUM');
    expect(rule.handle(request({ bill: '10000.01' }))).toBe('SINGLE_PAYMENT_ABOVE_MAXIMUM');
  });

  it('DailyLimitRule', () => {
    const rule = new DailyLimitRule(money('5000.00'), money('30000.00'));

    expect(rule.handle(request({ spentToday: '4900.00' }))).toBeNull();
    expect(rule.handle(request({ spentToday: '4900.01' }))).toBe('DAILY_LIMIT_EXCEEDED');
  });

  it('VelocityRule', () => {
    const rule = new VelocityRule(5);

    expect(rule.handle(request({ inWindow: 4 }))).toBeNull();
    expect(rule.handle(request({ inWindow: 5 }))).toBe('VELOCITY_EXCEEDED');
  });
});

describe('the order of the chain', () => {
  const both = request({ status: 'BLOCKED', inWindow: 9 });

  it('decides which reason is reported', () => {
    const blockedFirst = new BlockedAccountRule();
    blockedFirst.setNext(new VelocityRule(5));
    const velocityFirst = new VelocityRule(5);
    velocityFirst.setNext(new BlockedAccountRule());

    expect(blockedFirst.handle(both)).toBe('ACCOUNT_BLOCKED');
    expect(velocityFirst.handle(both)).toBe('VELOCITY_EXCEEDED');
  });
});
