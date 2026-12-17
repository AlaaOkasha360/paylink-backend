import { Money } from '../../../../lib/utils/money';
import {
  LedgerBalanceType,
  LedgerEntryType,
  TopUpMethod,
} from '../../enum/ledger.enum';
import {
  buildCreditPostings,
  buildFinalizeChargePostings,
  buildHoldPostings,
  buildReleaseHoldPostings,
  buildTopUpPostings,
  computeBalancesFromLedger,
  LedgerInvariantError,
} from './ledger-calculator';

describe('Ledger domain calculations', () => {
  it('computes exact available and held balances from immutable ledger entries', () => {
    const entries = [
      ...buildTopUpPostings(
        Money.fromDecimalString('500.00'),
        'TOPUP-1',
        TopUpMethod.SIMULATED_CARD,
      ),
      ...buildHoldPostings(
        Money.fromDecimalString('500.00'),
        Money.fromDecimalString('352.50'),
        'PAY-1',
      ),
    ];

    const balances = computeBalancesFromLedger(entries);

    expect(balances.availableBalance.toDecimalString()).toBe('147.50');
    expect(balances.heldBalance.toDecimalString()).toBe('352.50');
  });

  it('rejects hold when available balance is insufficient so balance never goes negative', () => {
    expect(() =>
      buildHoldPostings(
        Money.fromDecimalString('100.00'),
        Money.fromDecimalString('100.01'),
        'PAY-2',
      ),
    ).toThrow(LedgerInvariantError);

    try {
      buildHoldPostings(
        Money.fromDecimalString('100.00'),
        Money.fromDecimalString('100.01'),
        'PAY-2',
      );
    } catch (error) {
      expect((error as LedgerInvariantError).code).toBe('INSUFFICIENT_FUNDS');
    }
  });

  it('releases a hold back to available balance', () => {
    const topUp = buildTopUpPostings(
      Money.fromDecimalString('400.00'),
      'TOPUP-2',
      TopUpMethod.AGENT_CASH,
    );
    const hold = buildHoldPostings(
      Money.fromDecimalString('400.00'),
      Money.fromDecimalString('352.50'),
      'PAY-3',
    );
    const release = buildReleaseHoldPostings(
      Money.fromDecimalString('352.50'),
      Money.fromDecimalString('352.50'),
      'PAY-3',
      'AquaCo refused payment',
    );

    const balances = computeBalancesFromLedger([...topUp, ...hold, ...release]);

    expect(balances.availableBalance.toDecimalString()).toBe('400.00');
    expect(balances.heldBalance.toDecimalString()).toBe('0.00');
  });

  it('finalizes a charge from held balance leaving available intact', () => {
    const topUp = buildTopUpPostings(
      Money.fromDecimalString('400.00'),
      'TOPUP-3',
      TopUpMethod.SIMULATED_CARD,
    );
    const hold = buildHoldPostings(
      Money.fromDecimalString('400.00'),
      Money.fromDecimalString('352.50'),
      'PAY-4',
    );
    const finalize = buildFinalizeChargePostings(
      Money.fromDecimalString('352.50'),
      Money.fromDecimalString('350.00'),
      Money.fromDecimalString('2.50'),
      'PAY-4',
    );

    const balances = computeBalancesFromLedger([
      ...topUp,
      ...hold,
      ...finalize,
    ]);

    expect(balances.availableBalance.toDecimalString()).toBe('47.50');
    expect(balances.heldBalance.toDecimalString()).toBe('0.00');
  });

  it('rejects non-positive amounts and insufficient held funds', () => {
    expect(() =>
      buildTopUpPostings(
        Money.zero(),
        'TOPUP-ZERO',
        TopUpMethod.SIMULATED_CARD,
      ),
    ).toThrow(LedgerInvariantError);

    expect(() =>
      buildReleaseHoldPostings(
        Money.fromDecimalString('10.00'),
        Money.fromDecimalString('20.00'),
        'PAY-5',
        'Over-release',
      ),
    ).toThrow(LedgerInvariantError);

    expect(() =>
      buildFinalizeChargePostings(
        Money.fromDecimalString('100.00'),
        Money.fromDecimalString('100.00'),
        Money.fromDecimalString('-1.00'),
        'PAY-6',
      ),
    ).toThrow(LedgerInvariantError);

    expect(() =>
      buildFinalizeChargePostings(
        Money.fromDecimalString('50.00'),
        Money.fromDecimalString('100.00'),
        Money.fromDecimalString('2.50'),
        'PAY-7',
      ),
    ).toThrow(LedgerInvariantError);
  });

  it('builds credit postings for commissions or refunds', () => {
    const postings = buildCreditPostings(
      Money.fromDecimalString('1.00'),
      'PAY-8',
      LedgerEntryType.AGENT_COMMISSION,
      '40% commission for PAY-8',
    );

    expect(postings).toHaveLength(1);
    expect(postings[0].balanceType).toBe(LedgerBalanceType.AVAILABLE);
    expect(postings[0].amount.toDecimalString()).toBe('1.00');
  });
});
