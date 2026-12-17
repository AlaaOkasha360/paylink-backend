import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import type { ServiceType } from '../interface/fees-commissions.port';
import { FeeConfigurationEntity } from '../model/fee-configuration.entity';

@Injectable()
export class FeeConfigurationRepository {
  constructor(
    @InjectRepository(FeeConfigurationEntity)
    private readonly repository: Repository<FeeConfigurationEntity>,
  ) {}

  private getRepo(
    manager?: EntityManager,
  ): Repository<FeeConfigurationEntity> {
    return manager
      ? manager.getRepository(FeeConfigurationEntity)
      : this.repository;
  }

  async findAll(): Promise<FeeConfigurationEntity[]> {
    return this.repository.find({ order: { serviceType: 'ASC' } });
  }

  async findByServiceType(
    serviceType: ServiceType,
    manager?: EntityManager,
  ): Promise<FeeConfigurationEntity | null> {
    return this.getRepo(manager).findOne({ where: { serviceType } });
  }

  async save(
    entity: Partial<FeeConfigurationEntity>,
    manager?: EntityManager,
  ): Promise<FeeConfigurationEntity> {
    const repo = this.getRepo(manager);
    return repo.save(repo.create(entity));
  }
}
