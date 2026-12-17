import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';

import { AuditLogResponseDto } from '../dto/audit-log-response.dto';
import { AuditService } from '../service/audit.service';

@ApiTags('Admin Audit')
@Controller('admin/audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @ApiOperation({
    summary: 'List immutable audit log records for money movements and admin actions',
  })
  @ApiQuery({ name: 'entityType', required: false, example: 'LEDGER_ENTRY' })
  @ApiQuery({ name: 'entityId', required: false })
  @ApiQuery({ name: 'action', required: false, example: 'HOLD_FUNDS' })
  @ApiQuery({ name: 'limit', required: false, example: 50 })
  @ApiOkResponse({ type: [AuditLogResponseDto] })
  async listAuditLogs(
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('action') action?: string,
    @Query('limit') limitRaw?: string,
  ): Promise<AuditLogResponseDto[]> {
    const parsedLimit = limitRaw ? Number(limitRaw) : undefined;
    const logs = await this.auditService.listLogs({
      entityType,
      entityId,
      action,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : undefined,
    });

    return logs.map((log) => AuditLogResponseDto.fromEntity(log));
  }
}
