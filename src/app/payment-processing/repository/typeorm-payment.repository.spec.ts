import type { TransactionRunner } from '../../../lib/db/transaction-runner';
import { PaymentStatus } from '../enum/payment-status.enum';
import type { Payment } from '../model/payment.entity';
import { ConcurrentStatusChangeError, DuplicatePaymentError } from './payment.repository';
import { TypeOrmPaymentRepository } from './typeorm-payment.repository';

describe('TypeOrmPaymentRepository', () => {
  function setup({ insertedRows = 1, updatedRows = 1 } = {}) {
    const calls: string[] = [];
    let open = false;
    const note = (name: string) => calls.push(open ? `${name} in transaction` : name);
    const builder = {
      insert: () => builder,
      into: () => builder,
      values: () => builder,
      orIgnore: () => builder,
      returning: () => builder,
      execute: async () => {
        note('insert payment');
        return { raw: Array(insertedRows).fill({ id: 'p1' }) };
      },
    };
    const manager = {
      createQueryBuilder: () => builder,
      insert: async () => note('insert log'),
      update: async (_entity: unknown, where: object) => {
        note(`update where ${Object.keys(where).join(',')}`);
        return { affected: updatedRows };
      },
    };
    const transaction = {
      manager: () => manager,
      run: async (work: () => Promise<unknown>) => {
        open = true;
        try {
          return await work();
        } finally {
          open = false;
        }
      },
    } as unknown as TransactionRunner;
    return { repository: new TypeOrmPaymentRepository(transaction), calls };
  }

  const payment = { id: 'p1', status: PaymentStatus.INITIATED } as Payment;
  const log = {
    paymentId: 'p1',
    fromStatus: PaymentStatus.INITIATED,
    toStatus: PaymentStatus.REJECTED,
    triggerEvent: 'SYSTEM',
    reason: null,
    createdAt: new Date(),
  };

  it('inserts the payment and its log in one transaction', async () => {
    const { repository, calls } = setup();

    await repository.insert(payment);

    expect(calls).toEqual(['insert payment in transaction', 'insert log in transaction']);
  });

  it('reports a duplicate key without writing a log', async () => {
    const { repository, calls } = setup({ insertedRows: 0 });

    await expect(repository.insert(payment)).rejects.toThrow(DuplicatePaymentError);
    expect(calls).toEqual(['insert payment in transaction']);
  });

  it('updates only from the expected status, in one transaction with the log', async () => {
    const { repository, calls } = setup();

    await repository.saveStatus(payment, log);

    expect(calls).toEqual(['update where id,status in transaction', 'insert log in transaction']);
  });

  it('writes no log when the status was already changed by someone else', async () => {
    const { repository, calls } = setup({ updatedRows: 0 });

    await expect(repository.saveStatus(payment, log)).rejects.toThrow(ConcurrentStatusChangeError);
    expect(calls).toEqual(['update where id,status in transaction']);
  });
});
