import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { WalletEntity } from '../model/wallet.entity';

@Injectable()
export class WalletRepository {
  constructor(
    @InjectRepository(WalletEntity)
    private readonly repository: Repository<WalletEntity>,
  ) {}

  private getRepo(manager?: EntityManager): Repository<WalletEntity> {
    return manager ? manager.getRepository(WalletEntity) : this.repository;
  }

  async createForAccount(
    accountId: string,
    manager?: EntityManager,
  ): Promise<WalletEntity> {
    const repo = this.getRepo(manager);
    const wallet = repo.create({
      accountId,
      currency: 'EGP',
      availableBalance: '0.00',
      heldBalance: '0.00',
    });
    return repo.save(wallet);
  }

  async findById(
    walletId: string,
    manager?: EntityManager,
  ): Promise<WalletEntity | null> {
    return this.getRepo(manager).findOne({ where: { id: walletId } });
  }

  async findByAccountId(
    accountId: string,
    manager?: EntityManager,
  ): Promise<WalletEntity | null> {
    return this.getRepo(manager).findOne({ where: { accountId } });
  }

  /**
   * Acquires a row-level pessimistic write lock (SELECT ... FOR UPDATE) inside
   * a database transaction so concurrent payments against the same wallet are
   * serialized and balances can never go negative (Hard Case 4).
   */
  async findByIdForUpdate(
    walletId: string,
    manager: EntityManager,
  ): Promise<WalletEntity | null> {
    return manager.getRepository(WalletEntity).findOne({
      where: { id: walletId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async findByAccountIdForUpdate(
    accountId: string,
    manager: EntityManager,
  ): Promise<WalletEntity | null> {
    return manager.getRepository(WalletEntity).findOne({
      where: { accountId },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async save(
    wallet: WalletEntity,
    manager?: EntityManager,
  ): Promise<WalletEntity> {
    return this.getRepo(manager).save(wallet);
  }
}
