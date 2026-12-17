import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import {
  ApiBody,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { AccountStatusResponseDto, ReasonDto, SupportPaymentResponseDto } from '../dto/payment.dto';
import { parseReason } from '../dto/payment-validation';
import { ActorId, Roles, RolesGuard } from '../guard/roles.guard';
import { PaymentSupportService } from '../service/payment-support.service';

@ApiTags('Support')
@ApiHeader({ name: 'x-role', description: 'SUPPORT or ADMIN', required: true })
@ApiHeader({ name: 'x-actor-id', description: 'Who is acting (written to the audit log)', required: false })
@ApiForbiddenResponse({ description: 'FORBIDDEN: the role may not use this endpoint' })
@UseGuards(RolesGuard)
@Roles('SUPPORT', 'ADMIN')
@Controller('support')
export class SupportController {
  constructor(private readonly support: PaymentSupportService) {}

  @Get('payments/:reference')
  @ApiOperation({ summary: 'Any payment with its full status history' })
  @ApiParam({ name: 'reference' })
  @ApiOkResponse({ type: SupportPaymentResponseDto })
  @ApiNotFoundResponse({ description: 'PAYMENT_NOT_FOUND' })
  getPayment(@Param('reference') reference: string) {
    return this.support.getPayment(reference);
  }

  @Post('accounts/:id/block')
  @HttpCode(200)
  @ApiOperation({ summary: 'Block an account: every new payment of it is rejected with ACCOUNT_BLOCKED' })
  @ApiParam({ name: 'id', description: 'Account UUID' })
  @ApiBody({ type: ReasonDto })
  @ApiOkResponse({ type: AccountStatusResponseDto })
  block(@Param('id') id: string, @ActorId() actor: string, @Body() body: unknown) {
    return this.support.block(id, actor, parseReason(body));
  }

  @Post('accounts/:id/unblock')
  @HttpCode(200)
  @ApiOperation({ summary: 'Unblock an account' })
  @ApiParam({ name: 'id', description: 'Account UUID' })
  @ApiBody({ type: ReasonDto })
  @ApiOkResponse({ type: AccountStatusResponseDto })
  unblock(@Param('id') id: string, @ActorId() actor: string, @Body() body: unknown) {
    return this.support.unblock(id, actor, parseReason(body));
  }
}
