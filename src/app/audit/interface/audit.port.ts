export type AuditActorType =
  | 'CUSTOMER'
  | 'AGENT'
  | 'ADMIN'
  | 'SUPPORT'
  | 'SYSTEM';

export interface AuditRecordInput {
  actorId: string;
  actorType: AuditActorType;
  action: string;
  entityType: string;
  entityId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  reason: string;
}

export interface AuditPort {
  /**
   * Must be executed in the same database transaction as the money movement
   * or admin action it audits. If the audit record fails, the transaction rolls back.
   */
  record(entry: AuditRecordInput, transactionContext?: unknown): Promise<void>;
}
