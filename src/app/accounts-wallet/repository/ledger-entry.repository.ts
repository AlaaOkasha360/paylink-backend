import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import type { LedgerPosting } from '../domain/ledger/ledger-calculator';
import { LedgerEntryEntity } from '../model/ledger-entry.entity';

@Injectable()
export class LedgerEntryRepository {
  constructor(
    @InjectRepository(LedgerEntryEntity)
    private readonly repository: Repository<LedgerEntryEntity>,
  ) {}

  private getRepo(manager?: EntityManager): Repository<LedgerEntryEntity> {
    return manager
      ? manager.getRepository(LedgerEntryEntity)
      : this.repository;
  }

  /**
   * Append-only insert of immutable ledger entries. Existing rows are never updated.
   */
  async appendEntries(
    walletId: string,
    postings: ReadonlyArray<LedgerPosting>,
    manager: EntityManager,
  ): Promise<LedgerEntryEntity[]> {
    const repo = this.getRepo(manager);
    const entities = postings.map((posting) =>
      repo.create({
        walletId,
        entryType: posting.entryType,
        balanceType: posting.balanceType,
        amount: posting.amount.toDecimalString(),
        referenceId: posting.referenceId,
        description: posting.description,
      }),
    );

    return repo.save(entities);
  }

  async findByWalletId(
    walletId: string,
    manager?: EntityManager,
  ): Promise<LedgerEntryEntity[]> {
    return this.getRepo(manager).find({
      where: { walletId },
      order: { createdAt: 'ASC' },
    });
  }
}
