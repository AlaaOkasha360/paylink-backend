import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';

import {
  ReconciliationReportResponseDto,
  SettlementRecordResponseDto,
  UploadSettlementDto,
  UploadSettlementResponseDto,
} from '../dto/reconciliation.dto';
import { ReconciliationService } from '../service/reconciliation.service';

@ApiTags('Reconciliation')
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliationService: ReconciliationService) {}

  @Post('upload')
  @ApiOperation({
    summary:
      'Upload a biller nightly settlement CSV file, detect discrepancies, and publish SettlementUploaded',
  })
  @ApiCreatedResponse({ type: UploadSettlementResponseDto })
  async uploadSettlement(
    @Body() dto: UploadSettlementDto,
  ): Promise<UploadSettlementResponseDto> {
    const result = await this.reconciliationService.uploadAndReconcile({
      billerId: dto.billerId,
      billerCode: dto.billerCode,
      settlementDate: dto.settlementDate,
      csvContent: dto.csvContent,
      actorId: dto.actorId,
    });

    return {
      billerId: result.billerId,
      billerCode: result.billerCode,
      settlementDate: result.settlementDate,
      totalParsedRows: result.totalParsedRows,
      insertedCount: result.insertedCount,
      skippedDuplicates: result.skippedDuplicates,
      resolvedUnknownCount: result.resolvedUnknownCount,
      discrepancies: result.discrepancies.map((r) =>
        SettlementRecordResponseDto.fromEntity(r),
      ),
    };
  }

  @Get('reports/:date')
  @ApiOperation({
    summary: 'Retrieve the daily reconciliation difference report for a date',
  })
  @ApiParam({ name: 'date', example: '2026-12-17' })
  @ApiQuery({ name: 'billerId', required: false })
  @ApiOkResponse({ type: ReconciliationReportResponseDto })
  async getReport(
    @Param('date') date: string,
    @Query('billerId') billerId?: string,
  ): Promise<ReconciliationReportResponseDto> {
    const report = await this.reconciliationService.getDifferenceReport(
      date,
      billerId,
    );

    return {
      settlementDate: report.settlementDate,
      billerId: report.billerId,
      totalRecords: report.totalRecords,
      matchedCount: report.matchedCount,
      discrepancyCount: report.discrepancyCount,
      byDiscrepancyType: report.byDiscrepancyType,
      records: report.records.map((r) =>
        SettlementRecordResponseDto.fromEntity(r),
      ),
    };
  }
}
