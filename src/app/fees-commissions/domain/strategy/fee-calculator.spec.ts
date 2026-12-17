import { Money } from '../../../../lib/utils/money';
import { FeeModel } from '../../enum/fee.enum';
import {
  calculateAgentCommission,
  calculateFeeFromRule,
  type FeeRuleConfig,
} from './fee-calculator';
import { FeeStrategyResolver } from './fee-strategy.resolver';
import type { FeeStrategy } from './fee-strategy.interface';

describe('Fee calculation and agent commission rules (TDD)', () => {
  const electricityRule: FeeRuleConfig = {
    serviceType: 'ELECTRICITY',
    feeModel: FeeModel.FIXED,
    fixedAmount: '2.50',
  };

  const mobileRule: FeeRuleConfig = {
    serviceType: 'MOBILE',
    feeModel: FeeModel.PERCENTAGE,
    percentageRate: '0.015',
    minimumFee: '1.00',
  };

  const internetRule: FeeRuleConfig = {
    serviceType: 'INTERNET',
    feeModel: FeeModel.TIERED,
    tierThreshold: '200.00',
    tierLowFee: '2.00',
    tierHighFee: '4.00',
  };

  it('calculates fixed 2.50 EGP fee for electricity and water bills', () => {
    const fee = calculateFeeFromRule({
      billerId: 'biller-electroco',
      amount: Money.fromDecimalString('350.00'),
      date: new Date('2026-12-17T10:00:00Z'),
      rule: electricityRule,
    });

    expect(fee.toDecimalString()).toBe('2.50');
  });

  it('calculates 1.5% mobile top-up fee with HALF_UP rounding and 1.00 EGP minimum', () => {
    // 100.00 * 1.5% = 1.50 EGP
    const normal = calculateFeeFromRule({
      billerId: 'biller-topupnet',
      amount: Money.fromDecimalString('100.00'),
      date: new Date('2026-12-17T10:00:00Z'),
      rule: mobileRule,
    });
    expect(normal.toDecimalString()).toBe('1.50');

    // 50.00 * 1.5% = 0.75 EGP -> clamped to 1.00 EGP minimum
    const belowMin = calculateFeeFromRule({
      billerId: 'biller-topupnet',
      amount: Money.fromDecimalString('50.00'),
      date: new Date('2026-12-17T10:00:00Z'),
      rule: mobileRule,
    });
    expect(belowMin.toDecimalString()).toBe('1.00');

    // 33.33 * 1.5% = 0.49995 -> rounds HALF_UP to 0.50 -> clamped to 1.00 EGP minimum
    const roundedBelowMin = calculateFeeFromRule({
      billerId: 'biller-topupnet',
      amount: Money.fromDecimalString('33.33'),
      date: new Date('2026-12-17T10:00:00Z'),
      rule: mobileRule,
    });
    expect(roundedBelowMin.toDecimalString()).toBe('1.00');

    // 133.33 * 1.5% = 1.99995 -> rounds HALF_UP to 2.00 EGP
    const roundedAboveMin = calculateFeeFromRule({
      billerId: 'biller-topupnet',
      amount: Money.fromDecimalString('133.33'),
      date: new Date('2026-12-17T10:00:00Z'),
      rule: mobileRule,
    });
    expect(roundedAboveMin.toDecimalString()).toBe('2.00');
  });

  it('calculates tiered internet fee: 2.00 EGP up to 200.00 inclusive, 4.00 EGP above 200.00', () => {
    const atBoundary = calculateFeeFromRule({
      billerId: 'biller-netco',
      amount: Money.fromDecimalString('200.00'),
      date: new Date('2026-12-17T10:00:00Z'),
      rule: internetRule,
    });
    expect(atBoundary.toDecimalString()).toBe('2.00');

    const aboveBoundary = calculateFeeFromRule({
      billerId: 'biller-netco',
      amount: Money.fromDecimalString('200.01'),
      date: new Date('2026-12-17T10:00:00Z'),
      rule: internetRule,
    });
    expect(aboveBoundary.toDecimalString()).toBe('4.00');
  });

  it('returns 0.00 EGP during an active promotion for the promoted biller on inclusive dates', () => {
    const promoRule: FeeRuleConfig = {
      ...electricityRule,
      isPromoActive: true,
      promoBillerId: 'biller-electroco',
      promoStartDate: '2026-12-10',
      promoEndDate: '2026-12-20',
    };

    // Start date inclusive
    expect(
      calculateFeeFromRule({
        billerId: 'biller-electroco',
        amount: Money.fromDecimalString('350.00'),
        date: new Date('2026-12-10T00:00:00Z'),
        rule: promoRule,
      }).toDecimalString(),
    ).toBe('0.00');

    // End date inclusive
    expect(
      calculateFeeFromRule({
        billerId: 'biller-electroco',
        amount: Money.fromDecimalString('350.00'),
        date: new Date('2026-12-20T23:59:59Z'),
        rule: promoRule,
      }).toDecimalString(),
    ).toBe('0.00');

    // Different biller gets normal fee
    expect(
      calculateFeeFromRule({
        billerId: 'biller-aquaco',
        amount: Money.fromDecimalString('350.00'),
        date: new Date('2026-12-15T12:00:00Z'),
        rule: promoRule,
      }).toDecimalString(),
    ).toBe('2.50');

    // Outside promotion dates gets normal fee
    expect(
      calculateFeeFromRule({
        billerId: 'biller-electroco',
        amount: Money.fromDecimalString('350.00'),
        date: new Date('2026-12-21T00:00:00Z'),
        rule: promoRule,
      }).toDecimalString(),
    ).toBe('2.50');
  });

  it('calculates 40% agent commission rounded HALF_UP and returns 0.00 when fee is 0.00', () => {
    expect(
      calculateAgentCommission(
        Money.fromDecimalString('2.50'),
        '0.40',
      ).toDecimalString(),
    ).toBe('1.00');

    expect(
      calculateAgentCommission(Money.zero(), '0.40').toDecimalString(),
    ).toBe('0.00');

    // 1.13 * 0.40 = 0.452 -> 0.45; 1.14 * 0.40 = 0.456 -> 0.46
    expect(
      calculateAgentCommission(
        Money.fromDecimalString('1.14'),
        '0.40',
      ).toDecimalString(),
    ).toBe('0.46');
  });

  it('supports registering a custom strategy in FeeStrategyResolver without editing existing strategies', () => {
    const resolver = new FeeStrategyResolver();
    const customFixed: FeeStrategy = {
      model: FeeModel.FIXED,
      calculate: () => Money.fromDecimalString('5.00'),
    };
    resolver.register(customFixed);

    const fee = calculateFeeFromRule(
      {
        billerId: 'biller-electroco',
        amount: Money.fromDecimalString('100.00'),
        date: new Date('2026-12-17T10:00:00Z'),
        rule: electricityRule,
      },
      resolver,
    );

    expect(fee.toDecimalString()).toBe('5.00');
  });

  it('rejects unknown fee models and negative fee values', () => {
    expect(() =>
      calculateFeeFromRule({
        billerId: 'biller-electroco',
        amount: Money.fromDecimalString('100.00'),
        date: new Date('2026-12-17T10:00:00Z'),
        rule: {
          serviceType: 'ELECTRICITY',
          feeModel: 'UNKNOWN_MODEL' as FeeModel,
        },
      }),
    ).toThrow('No fee strategy registered');

    expect(() =>
      calculateFeeFromRule({
        billerId: 'biller-electroco',
        amount: Money.fromDecimalString('100.00'),
        date: new Date('2026-12-17T10:00:00Z'),
        rule: {
          serviceType: 'ELECTRICITY',
          feeModel: FeeModel.FIXED,
          fixedAmount: '-1.00',
        },
      }),
    ).toThrow('Fixed fee cannot be negative');
  });
});
