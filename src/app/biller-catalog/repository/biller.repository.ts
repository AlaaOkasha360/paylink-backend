import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { BillerEntity } from '../model/biller.entity';

@Injectable()
export class BillerRepository {
  constructor(
    @InjectRepository(BillerEntity)
    private readonly repository: Repository<BillerEntity>,
  ) {}

  private getRepo(manager?: EntityManager): Repository<BillerEntity> {
    return manager ? manager.getRepository(BillerEntity) : this.repository;
  }

  async findAll(includeDisabled = false): Promise<BillerEntity[]> {
    return this.repository.find({
      where: includeDisabled ? {} : { isEnabled: true },
      order: { name: 'ASC' },
    });
  }

  async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<BillerEntity | null> {
    return this.getRepo(manager).findOne({ where: { id } });
  }

  async findByCode(
    code: string,
    manager?: EntityManager,
  ): Promise<BillerEntity | null> {
    return this.getRepo(manager).findOne({ where: { code } });
  }

  async createAndSave(
    data: Partial<BillerEntity>,
    manager?: EntityManager,
  ): Promise<BillerEntity> {
    const repo = this.getRepo(manager);
    return repo.save(repo.create(data));
  }

  async save(
    entity: BillerEntity,
    manager?: EntityManager,
  ): Promise<BillerEntity> {
    return this.getRepo(manager).save(entity);
  }
}
