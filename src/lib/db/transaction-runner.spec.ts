import type { DataSource } from 'typeorm';
import { TypeOrmTransactionRunner } from './transaction-runner';

describe('TypeOrmTransactionRunner', () => {
  const manager = { query: async () => [] };
  const dataSource = {
    manager,
    transaction: async (work: (m: unknown) => unknown) => work(manager),
  } as unknown as DataSource;

  it('refuses to lock an account outside a transaction', async () => {
    const runner = new TypeOrmTransactionRunner(dataSource);

    await expect(runner.lockAccount('a1')).rejects.toThrow('inside run()');
  });

  it('locks an account inside a transaction', async () => {
    const runner = new TypeOrmTransactionRunner(dataSource);

    await expect(runner.run(() => runner.lockAccount('a1'))).resolves.toBeUndefined();
  });
});
