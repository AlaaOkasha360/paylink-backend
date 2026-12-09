/**
 * Exact-decimal monetary value object for PayLink (EGP).
 *
 * Internally stores amounts in integer piasters (1 EGP = 100 piasters) using
 * BigInt so floating-point arithmetic is never used for money (NFR-8).
 */
export class Money {
  private readonly piasters: bigint;
  public readonly currency: 'EGP';

  private constructor(piasters: bigint, currency: 'EGP' = 'EGP') {
    this.piasters = piasters;
    this.currency = currency;
  }

  static zero(): Money {
    return new Money(0n);
  }

  static fromPiasters(piasters: bigint | number | string): Money {
    if (typeof piasters === 'number' && !Number.isInteger(piasters)) {
      throw new Error(`Piasters must be an integer, received: ${piasters}`);
    }
    return new Money(BigInt(piasters));
  }

  /**
   * Parse an exact decimal string such as "350.00", "0.10", "-2.5", or "100".
   * Rejects floating-point numbers to prevent binary precision bugs.
   */
  static fromDecimalString(value: string): Money {
    const trimmed = value.trim();
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(trimmed);
    if (!match) {
      throw new Error(`Invalid decimal money string: "${value}"`);
    }

    const sign = match[1] === '-' ? -1n : 1n;
    const whole = BigInt(match[2]);
    const fracRaw = match[3] ?? '';

    if (fracRaw.length > 2) {
      throw new Error(
        `Money string "${value}" has more than 2 decimal places; round explicitly first.`,
      );
    }

    const frac = BigInt(fracRaw.padEnd(2, '0'));
    return new Money(sign * (whole * 100n + frac));
  }

  toPiasters(): bigint {
    return this.piasters;
  }

  toDecimalString(): string {
    const isNegative = this.piasters < 0n;
    const abs = isNegative ? -this.piasters : this.piasters;
    const whole = abs / 100n;
    const frac = (abs % 100n).toString().padStart(2, '0');
    return `${isNegative ? '-' : ''}${whole.toString()}.${frac}`;
  }

  add(other: Money): Money {
    return new Money(this.piasters + other.piasters);
  }

  subtract(other: Money): Money {
    return new Money(this.piasters - other.piasters);
  }

  /**
   * Multiply by a decimal rate expressed as a string (e.g. "0.015" for 1.5%,
   * "0.40" for 40%) using exact BigInt arithmetic with HALF_UP rounding.
   */
  multiplyRateHalfUp(rateDecimal: string): Money {
    const trimmed = rateDecimal.trim();
    const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
    if (!match) {
      throw new Error(`Invalid non-negative rate string: "${rateDecimal}"`);
    }

    const decimals = match[2]?.length ?? 0;
    const scale = 10n ** BigInt(decimals);
    const scaledRate = BigInt(match[1] + (match[2] ?? ''));

    const numerator = this.piasters * scaledRate;
    const isNegative = numerator < 0n;
    const absNum = isNegative ? -numerator : numerator;
    const quotient = absNum / scale;
    const remainder = absNum % scale;
    const rounded = remainder * 2n >= scale ? quotient + 1n : quotient;

    return new Money(isNegative ? -rounded : rounded);
  }

  isZero(): boolean {
    return this.piasters === 0n;
  }

  isNegative(): boolean {
    return this.piasters < 0n;
  }

  isPositive(): boolean {
    return this.piasters > 0n;
  }

  equals(other: Money): boolean {
    return this.piasters === other.piasters;
  }

  greaterThan(other: Money): boolean {
    return this.piasters > other.piasters;
  }

  greaterThanOrEqual(other: Money): boolean {
    return this.piasters >= other.piasters;
  }

  lessThan(other: Money): boolean {
    return this.piasters < other.piasters;
  }

  lessThanOrEqual(other: Money): boolean {
    return this.piasters <= other.piasters;
  }

  static max(a: Money, b: Money): Money {
    return a.greaterThanOrEqual(b) ? a : b;
  }
}
