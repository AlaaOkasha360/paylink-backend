import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { DomainError } from '../../../lib/error/domain.error';
import type { AuditPort, AuditRecordInput } from '../interface/audit.port';
import type { AuditLogEntity } from '../model/audit-log.entity';
import {
  AuditLogFilter,
  AuditLogRepository,
} from '../repository/audit-log.repository';

function isEntityManager(value: unknown): value is EntityManager {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getRepository' in value &&
    typeof (value as { getRepository?: unknown }).getRepository === 'function'
  );
}

@Injectable()
export class AuditService implements AuditPort {
  constructor(private readonly auditLogRepository: AuditLogRepository) {}

  async record(
    entry: AuditRecordInput,
    transactionContext?: unknown,
  ): Promise<void> {
    if (!entry.actorId.trim()) {
      throw new DomainError('INVALID_AUDIT_ENTRY', 'Audit actorId is required');
    }
    if (!entry.action.trim()) {
      throw new DomainError('INVALID_AUDIT_ENTRY', 'Audit action is required');
    }
    if (!entry.entityType.trim() || !entry.entityId.trim()) {
      throw new DomainError(
        'INVALID_AUDIT_ENTRY',
        'Audit entityType and entityId are required',
      );
    }
    if (!entry.reason.trim()) {
      throw new DomainError('INVALID_AUDIT_ENTRY', 'Audit reason is required');
    }

    const manager = isEntityManager(transactionContext)
      ? transactionContext
      : undefined;

    await this.auditLogRepository.insert(entry, manager);
  }

  async listLogs(filter: AuditLogFilter = {}): Promise<AuditLogEntity[]> {
    return this.auditLogRepository.findLogs(filter);
  }
}
