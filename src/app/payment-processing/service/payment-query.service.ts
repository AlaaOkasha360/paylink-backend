import { Injectable } from '@nestjs/common';
import { DomainError } from '../../../lib/error/domain.error';
import type { PaymentView } from '../interface/payment-request';
import { PaymentRepository } from '../repository/payment.repository';
import { toPaymentView } from './payment-view';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

/** Read side for customers: a customer sees only his own payments. */
@Injectable()
export class PaymentQueryService {
  constructor(private readonly payments: PaymentRepository) {}

  async getOwn(accountId: string, reference: string): Promise<PaymentView> {
    const payment = await this.payments.findByReference(reference);
    // Another customer's payment looks exactly like a missing one.
    if (!payment || payment.accountId !== accountId) {
      throw new DomainError('PAYMENT_NOT_FOUND', `No payment with reference ${reference}`);
    }
    return toPaymentView(payment);
  }

  async listOwn(accountId: string, limit = DEFAULT_PAGE_SIZE, offset = 0): Promise<PaymentView[]> {
    const page = Math.min(Math.max(limit, 1), MAX_PAGE_SIZE);
    const payments = await this.payments.listByAccount(accountId, page, Math.max(offset, 0));
    return payments.map(toPaymentView);
  }
}
