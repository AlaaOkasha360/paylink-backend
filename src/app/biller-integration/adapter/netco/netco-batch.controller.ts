import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { NetCoAdapter } from './netco.adapter';
import type {
  NetCoBatchResultSummary,
  NetCoBatchUploadSummary,
  PendingNetCoPayment,
} from './netco.adapter';

export class ImportNetCoResultsDto {
  @ApiProperty({
    description:
      'NetCo next-morning batch result CSV (header: payment_reference,subscriber_id,amount,status,biller_reference,failure_reason)',
    example:
      'payment_reference,subscriber_id,amount,status,biller_reference,failure_reason\nPL-1001,NET-5510,200.00,COMPLETED,NETCO-TX-9001,\n',
  })
  csv!: string;

  @ApiPropertyOptional({ example: 'NETCO-BATCH-101' })
  batchId?: string;
}

@ApiTags('NetCo Batch Integration')
@Controller('biller-batches/netco')
export class NetCoBatchController {
  constructor(private readonly netCoAdapter: NetCoAdapter) {}

  @Get('pending')
  @ApiOperation({
    summary: 'List queued NetCo internet payments awaiting daily CSV batch upload',
  })
  @ApiOkResponse({ description: 'Queued NetCo payments' })
  listPending(): PendingNetCoPayment[] {
    return this.netCoAdapter.getPendingPayments();
  }

  @Post('upload')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Upload all queued NetCo payments to NetCo as a daily batch CSV file',
  })
  @ApiOkResponse({ description: 'Batch CSV uploaded and accepted by NetCo' })
  uploadDailyBatch(): Promise<NetCoBatchUploadSummary> {
    return this.netCoAdapter.uploadDailyBatch();
  }

  @Post(':batchId/fetch-results')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Fetch NetCo next-morning result CSV for a batch and apply payment outcomes',
  })
  @ApiParam({ name: 'batchId', example: 'NETCO-BATCH-101' })
  @ApiOkResponse({ description: 'Batch result processing summary' })
  fetchBatchResults(
    @Param('batchId') batchId: string,
  ): Promise<NetCoBatchResultSummary> {
    return this.netCoAdapter.fetchBatchResults(batchId);
  }

  @Post('import-results')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Import a NetCo result CSV file directly and apply payment outcomes',
  })
  @ApiBody({ type: ImportNetCoResultsDto })
  @ApiOkResponse({ description: 'CSV result processing summary' })
  @ApiBadRequestResponse({ description: 'Missing or invalid CSV payload' })
  importResults(
    @Body() dto: ImportNetCoResultsDto,
  ): Promise<NetCoBatchResultSummary> {
    if (!dto || typeof dto.csv !== 'string' || !dto.csv.trim()) {
      throw new BadRequestException('csv payload is required');
    }
    return this.netCoAdapter.applyResultCsv(dto.csv, dto.batchId);
  }
}
