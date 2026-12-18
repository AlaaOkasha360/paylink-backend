import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  LimitsConfigResponseDto,
  UpdateLimitsConfigDto,
} from '../dto/limits-config.dto';
import { FraudCheckService } from '../service/fraud-check.service';

@ApiTags('Admin Limits Configuration')
@Controller('admin/config/limits')
export class LimitsConfigController {
  constructor(private readonly fraudCheckService: FraudCheckService) {}

  @Get()
  @ApiOperation({
    summary: 'Get active payment limit and velocity rules',
  })
  @ApiOkResponse({ type: LimitsConfigResponseDto })
  getLimits(): LimitsConfigResponseDto {
    const limits = this.fraudCheckService.getLimits();
    return {
      basicDailyLimitEgp: limits.basicDailyLimitEgp,
      verifiedDailyLimitEgp: limits.verifiedDailyLimitEgp,
      minSinglePaymentEgp: limits.minSinglePaymentEgp,
      maxSinglePaymentEgp: limits.maxSinglePaymentEgp,
      velocityMaxPayments: limits.velocityMaxPayments,
      velocityWindowSeconds: limits.velocityWindowSeconds,
      velocityBlockMinutes: limits.velocityBlockMinutes,
    };
  }

  @Patch()
  @ApiOperation({
    summary:
      'Admin: update payment limit and velocity values without redeploying (validated and audited; applied immediately in memory)',
  })
  @ApiOkResponse({ type: LimitsConfigResponseDto })
  async updateLimits(
    @Body() dto: UpdateLimitsConfigDto,
  ): Promise<LimitsConfigResponseDto> {
    const updated = await this.fraudCheckService.updateLimits({
      basicDailyLimitEgp: dto.basicDailyLimitEgp,
      verifiedDailyLimitEgp: dto.verifiedDailyLimitEgp,
      minSinglePaymentEgp: dto.minSinglePaymentEgp,
      maxSinglePaymentEgp: dto.maxSinglePaymentEgp,
      velocityMaxPayments: dto.velocityMaxPayments,
      velocityWindowSeconds: dto.velocityWindowSeconds,
      velocityBlockMinutes: dto.velocityBlockMinutes,
      actorId: dto.actorId ?? 'ADMIN',
      reason: dto.reason,
    });
    return {
      basicDailyLimitEgp: updated.basicDailyLimitEgp,
      verifiedDailyLimitEgp: updated.verifiedDailyLimitEgp,
      minSinglePaymentEgp: updated.minSinglePaymentEgp,
      maxSinglePaymentEgp: updated.maxSinglePaymentEgp,
      velocityMaxPayments: updated.velocityMaxPayments,
      velocityWindowSeconds: updated.velocityWindowSeconds,
      velocityBlockMinutes: updated.velocityBlockMinutes,
    };
  }
}
