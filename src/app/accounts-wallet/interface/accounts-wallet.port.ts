import { Money } from '../../../lib/utils/money';

export interface WalletBalances {
  walletId: string;
  accountId: string;
  currency: 'EGP';
  availableBalance: Money;
  heldBalance: Money;
}

export interface WalletPort {
  getBalances(accountId: string): Promise<WalletBalances>;

  holdFunds(
    walletId: string,
    amount: Money,
    reference: string,
    actorId: string,
  ): Promise<void>;

  releaseHold(
    walletId: string,
    amount: Money,
    reference: string,
    actorId: string,
    reason: string,
  ): Promise<void>;

  finalizeCharge(
    walletId: string,
    billAmount: Money,
    fee: Money,
    agentId: string | null,
    reference: string,
  ): Promise<void>;

  credit(
    walletId: string,
    amount: Money,
    reference: string,
    actorId: string,
    reason: string,
  ): Promise<void>;
}
