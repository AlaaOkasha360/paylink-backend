import { Money } from '../../../lib/utils/money';
import { PaymentStatus } from '../enum/payment-status.enum';
import type { Payment } from '../model/payment.entity';
import type { PaymentRepository } from '../repository/payment.repository';
import { PaymentQueryService } from './payment-query.service';

const payment = {
  id: 'p1',
  paymentReference: 'PL-1',
  accountId: 'acc-1',
  billerCode: 'electroco',
  billIdentifier: 'M-1',
  billAmount: Money.fromDecimalString('100.00'),
  serviceFee: Money.fromDecimalString('2.50'),
  totalAmount: Money.fromDecimalString('102.50'),
  status: PaymentStatus.COMPLETED,
  failureReason: null,
  createdAt: new Date('2026-12-17T10:00:00Z'),
  updatedAt: new Date('2026-12-17T10:00:01Z'),
} as Payment;

function setup() {
  const listByAccount = jest.fn(async () => [payment]);
  const repository = {
    findByReference: async (reference: string) => (reference === 'PL-1' ? payment : null),
    listByAccount,
  } as unknown as PaymentRepository;
  return { service: new PaymentQueryService(repository), listByAccount };
}

describe('PaymentQueryService', () => {
  it('returns my payment', async () => {
    expect(await setup().service.getOwn('acc-1', 'PL-1')).toMatchObject({ paymentReference: 'PL-1', totalAmount: '102.50' });
  });

  it('hides the payment of another customer as not found', async () => {
    await expect(setup().service.getOwn('acc-2', 'PL-1')).rejects.toMatchObject({ code: 'PAYMENT_NOT_FOUND' });
  });

  it('answers not found for an unknown reference', async () => {
    await expect(setup().service.getOwn('acc-1', 'PL-X')).rejects.toMatchObject({ code: 'PAYMENT_NOT_FOUND' });
  });

  it('limits the page size to 100 and never goes below 1 or 0', async () => {
    const t = setup();
    await t.service.listOwn('acc-1', 5000, -3);
    expect(t.listByAccount).toHaveBeenCalledWith('acc-1', 100, 0);
    await t.service.listOwn('acc-1', 0, 4);
    expect(t.listByAccount).toHaveBeenLastCalledWith('acc-1', 1, 4);
  });
});
