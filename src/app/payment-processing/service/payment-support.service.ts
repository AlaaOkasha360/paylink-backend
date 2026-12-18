import { Inject, Injectable } from '@nestjs/common';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { DomainError } from '../../../lib/error/domain.error';
import type { AccountPort } from '../../accounts-wallet/interface/account.port';
import type { PaymentView } from '../interface/payment-request';
import { PaymentRepository } from '../repository/payment.repository';
import { toPaymentView } from './payment-view';

export interface StatusHistoryEntry {
  fromStatus: string | null;
  toStatus: string;
  triggerEvent: string;
  reason: string | null;
  createdAt: string;
}

export interface SupportPaymentView extends PaymentView {
  accountId: string;
  history: StatusHistoryEntry[];
}

/** What support staff may do: read any payment with its history, block and unblock accounts. */
@Injectable()
export class PaymentSupportService {
  constructor(
    private readonly payments: PaymentRepository,
    @Inject(DI_TOKENS.ACCOUNT_PORT) private readonly accounts: AccountPort,
  ) {}

  async getPayment(reference: string): Promise<SupportPaymentView> {
    const payment = await this.payments.findByReference(reference);
    if (!payment) {
      throw new DomainError('PAYMENT_NOT_FOUND', `No payment with reference ${reference}`);
    }
    const logs = await this.payments.history(payment.id);
    return {
      ...toPaymentView(payment),
      accountId: payment.accountId,
      history: logs.map((log) => ({
        fromStatus: log.fromStatus,
        toStatus: log.toStatus,
        triggerEvent: log.triggerEvent,
        reason: log.reason,
        createdAt: log.createdAt.toISOString(),
      })),
    };
  }

  async block(accountId: string, actorId: string, reason: string): Promise<{ accountId: string; status: 'BLOCKED' }> {
    await this.accounts.block(accountId, actorId, reason);
    return { accountId, status: 'BLOCKED' };
  }

  async unblock(accountId: string, actorId: string, reason: string): Promise<{ accountId: string; status: 'ACTIVE' }> {
    await this.accounts.unblock(accountId, actorId, reason);
    return { accountId, status: 'ACTIVE' };
  }
}
