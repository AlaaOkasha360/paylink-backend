import { Money } from '../../../../lib/utils/money';
import {
  LedgerBalanceType,
  LedgerEntryType,
  TopUpMethod,
} from '../../enum/ledger.enum';

export interface LedgerEntryRecord {
  balanceType: LedgerBalanceType;
  amount: Money;
}

export interface ComputedBalances {
  availableBalance: Money;
  heldBalance: Money;
}

export interface LedgerPosting {
  entryType: LedgerEntryType;
  balanceType: LedgerBalanceType;
  amount: Money;
  referenceId: string;
  description: string;
}

export class LedgerInvariantError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'LedgerInvariantError';
  }
}

/**
 * Derives available and held wallet balances strictly by summing immutable
 * ledger entries using exact decimal arithmetic (zero floats).
 */
export function computeBalancesFromLedger(
  entries: ReadonlyArray<LedgerEntryRecord>,
): ComputedBalances {
  let availableBalance = Money.zero();
  let heldBalance = Money.zero();

  for (const entry of entries) {
    if (entry.balanceType === LedgerBalanceType.AVAILABLE) {
      availableBalance = availableBalance.add(entry.amount);
    } else if (entry.balanceType === LedgerBalanceType.HELD) {
      heldBalance = heldBalance.add(entry.amount);
    }
  }

  return { availableBalance, heldBalance };
}

function assertPositiveAmount(amount: Money, operation: string): void {
  if (!amount.isPositive()) {
    throw new LedgerInvariantError(
      'INVALID_AMOUNT',
      `${operation} amount must be greater than 0.00 EGP`,
    );
  }
}

function negate(amount: Money): Money {
  return Money.zero().subtract(amount);
}

export function buildTopUpPostings(
  amount: Money,
  referenceId: string,
  method: TopUpMethod,
): LedgerPosting[] {
  assertPositiveAmount(amount, 'Top-up');

  return [
    {
      entryType: LedgerEntryType.TOP_UP,
      balanceType: LedgerBalanceType.AVAILABLE,
      amount,
      referenceId,
      description: `Wallet top-up via ${method}`,
    },
  ];
}

export function buildHoldPostings(
  currentAvailable: Money,
  amount: Money,
  referenceId: string,
): LedgerPosting[] {
  assertPositiveAmount(amount, 'Hold');

  if (currentAvailable.lessThan(amount)) {
    throw new LedgerInvariantError(
      'INSUFFICIENT_FUNDS',
      `Insufficient available balance: required ${amount.toDecimalString()} EGP, available ${currentAvailable.toDecimalString()} EGP`,
    );
  }

  return [
    {
      entryType: LedgerEntryType.HOLD,
      balanceType: LedgerBalanceType.AVAILABLE,
      amount: negate(amount),
      referenceId,
      description: `Reserve available funds for payment ${referenceId}`,
    },
    {
      entryType: LedgerEntryType.HOLD,
      balanceType: LedgerBalanceType.HELD,
      amount,
      referenceId,
      description: `Hold funds for payment ${referenceId}`,
    },
  ];
}

export function buildReleaseHoldPostings(
  currentHeld: Money,
  amount: Money,
  referenceId: string,
  reason: string,
): LedgerPosting[] {
  assertPositiveAmount(amount, 'Release hold');

  if (currentHeld.lessThan(amount)) {
    throw new LedgerInvariantError(
      'INSUFFICIENT_HELD_FUNDS',
      `Insufficient held balance: requested ${amount.toDecimalString()} EGP, held ${currentHeld.toDecimalString()} EGP`,
    );
  }

  return [
    {
      entryType: LedgerEntryType.RELEASE_HOLD,
      balanceType: LedgerBalanceType.HELD,
      amount: negate(amount),
      referenceId,
      description: `Release hold for ${referenceId}: ${reason}`,
    },
    {
      entryType: LedgerEntryType.RELEASE_HOLD,
      balanceType: LedgerBalanceType.AVAILABLE,
      amount,
      referenceId,
      description: `Return released hold for ${referenceId}: ${reason}`,
    },
  ];
}

export function buildFinalizeChargePostings(
  currentHeld: Money,
  billAmount: Money,
  fee: Money,
  referenceId: string,
): LedgerPosting[] {
  assertPositiveAmount(billAmount, 'Finalize charge bill');
  if (fee.isNegative()) {
    throw new LedgerInvariantError(
      'INVALID_AMOUNT',
      'Service fee cannot be negative',
    );
  }

  const total = billAmount.add(fee);
  if (currentHeld.lessThan(total)) {
    throw new LedgerInvariantError(
      'INSUFFICIENT_HELD_FUNDS',
      `Insufficient held balance to finalize charge: required ${total.toDecimalString()} EGP, held ${currentHeld.toDecimalString()} EGP`,
    );
  }

  return [
    {
      entryType: LedgerEntryType.FINAL_CHARGE,
      balanceType: LedgerBalanceType.HELD,
      amount: negate(total),
      referenceId,
      description: `Finalize payment ${referenceId} (bill ${billAmount.toDecimalString()} EGP + fee ${fee.toDecimalString()} EGP)`,
    },
  ];
}

export function buildCreditPostings(
  amount: Money,
  referenceId: string,
  entryType: LedgerEntryType,
  reason: string,
): LedgerPosting[] {
  assertPositiveAmount(amount, 'Credit');

  return [
    {
      entryType,
      balanceType: LedgerBalanceType.AVAILABLE,
      amount,
      referenceId,
      description: reason,
    },
  ];
}
