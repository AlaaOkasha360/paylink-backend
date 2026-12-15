import { AsyncLocalStorage } from 'node:async_hooks';
import { Global, Injectable, Module } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

/** An abstract class so that it can be used as a DI token. */
export abstract class TransactionRunner {
  /** Runs work in one database transaction. A nested call joins the outer transaction. */
  abstract run<T>(work: () => Promise<T>): Promise<T>;
  /** Serialises work for one account until the current transaction ends. */
  abstract lockAccount(accountId: string): Promise<void>;
  /** The entity manager of the current transaction. Repositories must use it. */
  abstract manager(): EntityManager;
}

@Injectable()
export class TypeOrmTransactionRunner extends TransactionRunner {
  private readonly context = new AsyncLocalStorage<EntityManager>();

  constructor(private readonly dataSource: DataSource) {
    super();
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    if (this.context.getStore()) return work();
    return this.dataSource.transaction((manager) =>
      this.context.run(manager, work),
    );
  }

  async lockAccount(accountId: string): Promise<void> {
    // An xact lock taken outside a transaction is released at once, so fail loudly.
    if (!this.context.getStore()) {
      throw new Error('lockAccount must be called inside run()');
    }
    await this.manager().query(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [accountId],
    );
  }

  manager(): EntityManager {
    return this.context.getStore() ?? this.dataSource.manager;
  }
}

@Global()
@Module({
  providers: [{ provide: TransactionRunner, useClass: TypeOrmTransactionRunner }],
  exports: [TransactionRunner],
})
export class TransactionModule {}
