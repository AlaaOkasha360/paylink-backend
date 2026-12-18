import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';

import {
  AddBillerServiceDto,
  BillerResponseDto,
  BillerServiceResponseDto,
  CreateBillerDto,
  UpdateBillerDto,
  UpdateBillerServiceDto,
} from '../dto/biller-catalog.dto';
import { BillerCatalogService } from '../service/biller-catalog.service';

@ApiTags('Biller Catalog')
@Controller()
export class BillerCatalogController {
  constructor(private readonly billerCatalogService: BillerCatalogService) {}

  @Get('billers')
  @ApiOperation({ summary: 'List configured billers (active by default)' })
  @ApiQuery({ name: 'includeDisabled', required: false, type: Boolean })
  @ApiOkResponse({ type: [BillerResponseDto] })
  async listBillers(
    @Query('includeDisabled') includeDisabled?: string,
  ): Promise<BillerResponseDto[]> {
    const billers = await this.billerCatalogService.listBillers(
      includeDisabled === 'true',
    );
    return billers.map((b) => BillerResponseDto.fromEntity(b));
  }

  @Get('billers/:id/services')
  @ApiOperation({
    summary: 'List services and required input fields for a biller',
  })
  @ApiParam({ name: 'id', description: 'Biller UUID' })
  @ApiQuery({ name: 'includeDisabled', required: false, type: Boolean })
  @ApiOkResponse({ type: [BillerServiceResponseDto] })
  async listServices(
    @Param('id') id: string,
    @Query('includeDisabled') includeDisabled?: string,
  ): Promise<BillerServiceResponseDto[]> {
    const services = await this.billerCatalogService.listServicesForBiller(
      id,
      includeDisabled === 'true',
    );
    return services.map((s) => BillerServiceResponseDto.fromEntity(s));
  }

  @Post('admin/billers')
  @ApiOperation({
    summary: 'Admin: add a new biller and its services (audited)',
  })
  @ApiCreatedResponse({ type: BillerResponseDto })
  async createBiller(
    @Body() dto: CreateBillerDto,
  ): Promise<BillerResponseDto> {
    const { biller, services } = await this.billerCatalogService.createBiller({
      name: dto.name,
      code: dto.code,
      protocol: dto.protocol,
      timeoutSeconds: dto.timeoutSeconds,
      services: dto.services,
      actorId: dto.actorId ?? 'ADMIN',
      reason: dto.reason,
    });
    return BillerResponseDto.fromEntity(biller, services);
  }

  @Patch('admin/billers/:id')
  @ApiOperation({
    summary: 'Admin: edit, enable, or disable an existing biller (audited)',
  })
  @ApiParam({ name: 'id', description: 'Biller UUID' })
  @ApiOkResponse({ type: BillerResponseDto })
  async updateBiller(
    @Param('id') id: string,
    @Body() dto: UpdateBillerDto,
  ): Promise<BillerResponseDto> {
    const updated = await this.billerCatalogService.updateBiller(id, {
      name: dto.name,
      protocol: dto.protocol,
      timeoutSeconds: dto.timeoutSeconds,
      isEnabled: dto.isEnabled,
      actorId: dto.actorId ?? 'ADMIN',
      reason: dto.reason,
    });
    return BillerResponseDto.fromEntity(updated);
  }

  @Post('admin/billers/:id/services')
  @ApiOperation({
    summary: 'Admin: add a new service to an existing biller (audited)',
  })
  @ApiParam({ name: 'id', description: 'Biller UUID' })
  @ApiCreatedResponse({ type: BillerServiceResponseDto })
  async addService(
    @Param('id') id: string,
    @Body() dto: AddBillerServiceDto,
  ): Promise<BillerServiceResponseDto> {
    const created = await this.billerCatalogService.addService(id, {
      serviceName: dto.serviceName,
      serviceType: dto.serviceType,
      minAmount: dto.minAmount,
      maxAmount: dto.maxAmount,
      requiredFields: dto.requiredFields,
      actorId: dto.actorId ?? 'ADMIN',
      reason: dto.reason,
    });
    return BillerServiceResponseDto.fromEntity(created);
  }

  @Patch('admin/billers/:id/services/:serviceId')
  @ApiOperation({
    summary:
      'Admin: edit, enable, or disable an individual biller service (audited)',
  })
  @ApiParam({ name: 'id', description: 'Biller UUID' })
  @ApiParam({ name: 'serviceId', description: 'Biller service UUID' })
  @ApiOkResponse({ type: BillerServiceResponseDto })
  async updateService(
    @Param('id') id: string,
    @Param('serviceId') serviceId: string,
    @Body() dto: UpdateBillerServiceDto,
  ): Promise<BillerServiceResponseDto> {
    const updated = await this.billerCatalogService.updateService(
      id,
      serviceId,
      {
        serviceName: dto.serviceName,
        serviceType: dto.serviceType,
        minAmount: dto.minAmount,
        maxAmount: dto.maxAmount,
        requiredFields: dto.requiredFields,
        isEnabled: dto.isEnabled,
        actorId: dto.actorId ?? 'ADMIN',
        reason: dto.reason,
      },
    );
    return BillerServiceResponseDto.fromEntity(updated);
  }
}
