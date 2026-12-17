import { Money } from '../../../lib/utils/money';
import { PaymentStatus } from '../enum/payment-status.enum';
import type { Payment } from '../model/payment.entity';
import type { PaymentRepository } from '../repository/payment.repository';
import { PaymentSupportService } from './payment-support.service';

const payment = {
  id: 'p1',
  paymentReference: 'PL-1',
  accountId: 'acc-1',
  billerCode: 'electroco',
  billIdentifier: 'M-1',
  billAmount: Money.fromDecimalString('100.00'),
  serviceFee: Money.fromDecimalString('2.50'),
  totalAmount: Money.fromDecimalString('102.50'),
  status: PaymentStatus.REJECTED,
  failureReason: 'DAILY_LIMIT_EXCEEDED',
  createdAt: new Date('2026-12-17T10:00:00Z'),
  updatedAt: new Date('2026-12-17T10:00:00Z'),
} as Payment;

function setup() {
  const repository = {
    findByReference: async (reference: string) => (reference === 'PL-1' ? payment : null),
    history: async () => [
      {
        fromStatus: 'INITIATED',
        toStatus: 'REJECTED',
        triggerEvent: 'FRAUD_CHECK',
        reason: 'DAILY_LIMIT_EXCEEDED',
        createdAt: new Date('2026-12-17T10:00:00Z'),
      },
    ],
  } as unknown as PaymentRepository;
  const accounts = {
    findForPayment: jest.fn(),
    block: jest.fn(async () => undefined),
    unblock: jest.fn(async () => undefined),
  };
  return { service: new PaymentSupportService(repository, accounts), accounts };
}

describe('PaymentSupportService', () => {
  it('shows a payment of any customer with its history', async () => {
    const view = await setup().service.getPayment('PL-1');
    expect(view).toMatchObject({ accountId: 'acc-1', failureReason: 'DAILY_LIMIT_EXCEEDED' });
    expect(view.history).toEqual([expect.objectContaining({ toStatus: 'REJECTED', triggerEvent: 'FRAUD_CHECK' })]);
  });

  it('answers not found for an unknown reference', async () => {
    await expect(setup().service.getPayment('PL-X')).rejects.toMatchObject({ code: 'PAYMENT_NOT_FOUND' });
  });

  it('blocks and unblocks through the account port, with the actor and the reason', async () => {
    const t = setup();
    expect(await t.service.block('acc-1', 'agent-7', 'fraud')).toEqual({ accountId: 'acc-1', status: 'BLOCKED' });
    expect(t.accounts.block).toHaveBeenCalledWith('acc-1', 'agent-7', 'fraud');
    expect(await t.service.unblock('acc-1', 'agent-7', 'cleared')).toEqual({ accountId: 'acc-1', status: 'ACTIVE' });
    expect(t.accounts.unblock).toHaveBeenCalledWith('acc-1', 'agent-7', 'cleared');
  });
});
