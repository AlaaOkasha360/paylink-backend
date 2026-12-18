import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { BillerServiceEntity } from '../model/biller-service.entity';

@Injectable()
export class BillerServiceRepository {
  constructor(
    @InjectRepository(BillerServiceEntity)
    private readonly repository: Repository<BillerServiceEntity>,
  ) {}

  private getRepo(manager?: EntityManager): Repository<BillerServiceEntity> {
    return manager
      ? manager.getRepository(BillerServiceEntity)
      : this.repository;
  }

  async findByBillerId(
    billerId: string,
    includeDisabled = false,
  ): Promise<BillerServiceEntity[]> {
    return this.repository.find({
      where: includeDisabled ? { billerId } : { billerId, isEnabled: true },
      order: { serviceName: 'ASC' },
    });
  }

  async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<BillerServiceEntity | null> {
    return this.getRepo(manager).findOne({ where: { id } });
  }

  async createMany(
    items: Array<Partial<BillerServiceEntity>>,
    manager?: EntityManager,
  ): Promise<BillerServiceEntity[]> {
    const repo = this.getRepo(manager);
    const entities = items.map((item) => repo.create(item));
    return repo.save(entities);
  }

  async save(
    entity: BillerServiceEntity,
    manager?: EntityManager,
  ): Promise<BillerServiceEntity> {
    return this.getRepo(manager).save(entity);
  }
}
