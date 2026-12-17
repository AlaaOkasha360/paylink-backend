import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { AccountEntity } from '../model/account.entity';

@Injectable()
export class AccountRepository {
  constructor(
    @InjectRepository(AccountEntity)
    private readonly repository: Repository<AccountEntity>,
  ) {}

  private getRepo(manager?: EntityManager): Repository<AccountEntity> {
    return manager ? manager.getRepository(AccountEntity) : this.repository;
  }

  async createAndSave(
    data: Partial<AccountEntity>,
    manager?: EntityManager,
  ): Promise<AccountEntity> {
    const repo = this.getRepo(manager);
    const entity = repo.create(data);
    return repo.save(entity);
  }

  async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<AccountEntity | null> {
    return this.getRepo(manager).findOne({ where: { id } });
  }

  async findByEmail(
    email: string,
    manager?: EntityManager,
  ): Promise<AccountEntity | null> {
    return this.getRepo(manager).findOne({ where: { email } });
  }

  async save(
    entity: AccountEntity,
    manager?: EntityManager,
  ): Promise<AccountEntity> {
    return this.getRepo(manager).save(entity);
  }
}
