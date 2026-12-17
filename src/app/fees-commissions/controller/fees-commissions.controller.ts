import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

import { FeeConfigResponseDto, UpdateFeeConfigDto } from '../dto/fee-config.dto';
import { FeesCommissionsService } from '../service/fees-commissions.service';

@ApiTags('Admin Fees Configuration')
@Controller('admin/config/fees')
export class FeesCommissionsController {
  constructor(
    private readonly feesCommissionsService: FeesCommissionsService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List active fee and promotion configurations per service type',
  })
  @ApiOkResponse({ type: [FeeConfigResponseDto] })
  async listConfigs(): Promise<FeeConfigResponseDto[]> {
    return this.feesCommissionsService.listConfigurations();
  }

  @Patch()
  @ApiOperation({
    summary:
      'Admin: update fee or promotion values without redeploying (validated and audited)',
  })
  @ApiOkResponse({ type: FeeConfigResponseDto })
  async updateConfig(
    @Body() dto: UpdateFeeConfigDto,
  ): Promise<FeeConfigResponseDto> {
    const saved = await this.feesCommissionsService.updateConfiguration({
      serviceType: dto.serviceType,
      feeModel: dto.feeModel,
      fixedAmount: dto.fixedAmount,
      percentageRate: dto.percentageRate,
      minimumFee: dto.minimumFee,
      tierThreshold: dto.tierThreshold,
      tierLowFee: dto.tierLowFee,
      tierHighFee: dto.tierHighFee,
      isPromoActive: dto.isPromoActive,
      promoBillerId: dto.promoBillerId,
      promoStartDate: dto.promoStartDate,
      promoEndDate: dto.promoEndDate,
      actorId: dto.actorId ?? 'ADMIN',
      reason: dto.reason,
    });

    return {
      serviceType: saved.serviceType,
      feeModel: saved.feeModel,
      fixedAmount: saved.fixedAmount,
      percentageRate: saved.percentageRate,
      minimumFee: saved.minimumFee,
      tierThreshold: saved.tierThreshold,
      tierLowFee: saved.tierLowFee,
      tierHighFee: saved.tierHighFee,
      isPromoActive: saved.isPromoActive,
      promoBillerId: saved.promoBillerId,
      promoStartDate: saved.promoStartDate,
      promoEndDate: saved.promoEndDate,
    };
  }
}
