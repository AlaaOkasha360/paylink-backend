import { Money } from './money';

describe('Money (exact decimal arithmetic)', () => {
  it('adds 0.10 + 0.20 to equal exactly 0.30', () => {
    const a = Money.fromDecimalString('0.10');
    const b = Money.fromDecimalString('0.20');

    expect(a.add(b).toDecimalString()).toBe('0.30');
  });

  it('converts between decimal strings and piasters without precision loss', () => {
    const amount = Money.fromDecimalString('352.50');

    expect(amount.toPiasters()).toBe(35250n);
    expect(Money.fromPiasters(35250n).toDecimalString()).toBe('352.50');
  });

  it('rounds percentage calculations HALF_UP to 2 decimal places', () => {
    // 33.33 * 1.5% = 0.49995 -> rounds HALF_UP to 0.50
    const amount = Money.fromDecimalString('33.33');
    const fee = amount.multiplyRateHalfUp('0.015');

    expect(fee.toDecimalString()).toBe('0.50');

    // 40% commission on 2.50 EGP fee = 1.00 EGP
    const commission = Money.fromDecimalString('2.50').multiplyRateHalfUp('0.40');
    expect(commission.toDecimalString()).toBe('1.00');
  });

  it('rejects malformed strings or more than 2 decimal places', () => {
    expect(() => Money.fromDecimalString('10.123')).toThrow();
    expect(() => Money.fromDecimalString('abc')).toThrow();
  });
});
