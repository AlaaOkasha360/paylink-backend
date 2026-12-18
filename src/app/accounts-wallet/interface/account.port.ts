import type { AccountStatus, AccountType, VerificationLevel } from '../enum/account.enum';

/** What Payment Processing needs to know about the paying account. */
export interface PaymentAccount {
  accountId: string;
  walletId: string;
  accountType: `${AccountType}`;
  verificationLevel: `${VerificationLevel}`;
  status: `${AccountStatus}`;
}

export interface AccountPort {
  /** The account with its wallet, or null when either does not exist. */
  findForPayment(accountId: string): Promise<PaymentAccount | null>;
  /** Blocks the account. Blocking a blocked account changes nothing. Written to the audit log. */
  block(accountId: string, actorId: string, reason: string): Promise<void>;
  unblock(accountId: string, actorId: string, reason: string): Promise<void>;
}
