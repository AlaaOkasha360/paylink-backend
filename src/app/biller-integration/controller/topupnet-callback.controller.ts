import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import {
  TopUpNetCallbackDto,
  TopUpNetCallbackResponseDto,
} from '../dto/topupnet-callback.dto';
import { TopUpNetCallbackService } from '../service/topupnet-callback.service';
import { validateTopUpNetCallback } from '../validation/topupnet-callback.validation';

/**
 * Webhook endpoint receiving asynchronous payment outcomes from TopUpNet.
 * Dependency rule: controller -> service, dto, validation only.
 */
@ApiTags('callbacks')
@Controller('callbacks')
export class TopUpNetCallbackController {
  constructor(private readonly callbackService: TopUpNetCallbackService) {}

  @Post('topupnet')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Receive asynchronous payment outcome callback from TopUpNet',
    description:
      'Validates and logs every TopUpNet callback (including duplicate deliveries) and forwards the outcome to PaymentResultPort.',
  })
  @ApiBody({ type: TopUpNetCallbackDto })
  @ApiOkResponse({
    description: 'Callback acknowledged and logged (applied or safely ignored as duplicate)',
    type: TopUpNetCallbackResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Malformed or incomplete TopUpNet callback payload',
  })
  async receiveTopUpNetCallback(
    @Body() body: unknown,
  ): Promise<TopUpNetCallbackResponseDto> {
    const validated = validateTopUpNetCallback(body);
    return this.callbackService.handleCallback(validated);
  }
}
