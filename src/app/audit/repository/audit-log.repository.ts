import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, FindOptionsWhere, Repository } from 'typeorm';

import type { AuditRecordInput } from '../interface/audit.port';
import { AuditLogEntity } from '../model/audit-log.entity';

export interface AuditLogFilter {
  entityType?: string;
  entityId?: string;
  action?: string;
  limit?: number;
}

@Injectable()
export class AuditLogRepository {
  constructor(
    @InjectRepository(AuditLogEntity)
    private readonly repository: Repository<AuditLogEntity>,
  ) {}

  async insert(
    input: AuditRecordInput,
    manager?: EntityManager,
  ): Promise<AuditLogEntity> {
    const repo = manager
      ? manager.getRepository(AuditLogEntity)
      : this.repository;

    const entity = repo.create({
      actorId: input.actorId,
      actorType: input.actorType,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      beforeState: input.before ?? null,
      afterState: input.after ?? null,
      reason: input.reason,
    });

    return repo.save(entity);
  }

  async findLogs(filter: AuditLogFilter = {}): Promise<AuditLogEntity[]> {
    const where: FindOptionsWhere<AuditLogEntity> = {};
    if (filter.entityType) {
      where.entityType = filter.entityType;
    }
    if (filter.entityId) {
      where.entityId = filter.entityId;
    }
    if (filter.action) {
      where.action = filter.action;
    }

    const limit = Math.min(Math.max(filter.limit ?? 50, 1), 200);

    return this.repository.find({
      where,
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  /**
   * NFR-5 consistency query: counts ledger entries that do not have a matching
   * audit record (must always be 0).
   */
  async countUnauditedLedgerEntries(manager?: EntityManager): Promise<number> {
    const runner = manager ?? this.repository.manager;
    const rows: Array<{ count: string }> = await runner.query(`
      SELECT COUNT(*)::text AS count
      FROM ledger_entries le
      WHERE NOT EXISTS (
        SELECT 1
        FROM audit_logs al
        WHERE al.entity_type = 'LEDGER_ENTRY'
          AND al.entity_id = le.id::text
      )
    `);
    return Number(rows[0]?.count ?? 0);
  }
}
