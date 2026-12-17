import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { CommissionEntity } from '../model/commission.entity';

@Injectable()
export class CommissionRepository {
  constructor(
    @InjectRepository(CommissionEntity)
    private readonly repository: Repository<CommissionEntity>,
  ) {}

  private getRepo(manager?: EntityManager): Repository<CommissionEntity> {
    return manager ? manager.getRepository(CommissionEntity) : this.repository;
  }

  async createAndSave(
    data: Partial<CommissionEntity>,
    manager?: EntityManager,
  ): Promise<CommissionEntity> {
    const repo = this.getRepo(manager);
    return repo.save(repo.create(data));
  }

  async findByPaymentId(paymentId: string): Promise<CommissionEntity | null> {
    return this.repository.findOne({ where: { paymentId } });
  }
}
