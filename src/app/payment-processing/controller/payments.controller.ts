import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { InquireDto, InquiryResponseDto, PayDto, PaymentResponseDto } from '../dto/payment.dto';
import { parseInquiry, parsePage, parsePay } from '../dto/payment-validation';
import { CallerAccountId, IdempotencyKey, RolesGuard } from '../guard/roles.guard';
import { PaymentQueryService } from '../service/payment-query.service';
import { PaymentService } from '../service/payment.service';

const accountHeader = { name: 'x-account-id', description: 'The paying customer', required: true };

@ApiTags('Payments')
@ApiHeader(accountHeader)
@UseGuards(RolesGuard)
@Controller('payments')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentService,
    private readonly queries: PaymentQueryService,
  ) {}

  @Post('inquire')
  @HttpCode(200)
  @ApiOperation({ summary: 'Ask the biller for the bill and show the fee and the total. Creates nothing.' })
  @ApiBody({ type: InquireDto })
  @ApiOkResponse({ type: InquiryResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR' })
  inquire(@CallerAccountId() accountId: string, @Body() body: unknown): Promise<InquiryResponseDto> {
    return this.payments.inquire(accountId, parseInquiry(body));
  }

  @Post()
  @ApiOperation({
    summary: 'Pay a bill. Repeating the same Idempotency-Key returns the first result and never charges twice.',
    description:
      'The response shows the status at the end of the request: COMPLETED, FAILED/REFUNDED, REJECTED (failureReason holds the rule), ' +
      'SENT_TO_BILLER (the biller will call back) or UNKNOWN (never refunded automatically; it is resolved by retries or reconciliation).',
  })
  @ApiHeader({ name: 'Idempotency-Key', description: 'Unique per payment attempt, at most 150 characters', required: true })
  @ApiBody({ type: PayDto })
  @ApiCreatedResponse({ type: PaymentResponseDto })
  @ApiBadRequestResponse({ description: 'VALIDATION_ERROR, INVALID_AMOUNT, IDEMPOTENCY_KEY_INVALID' })
  @ApiUnprocessableEntityResponse({ description: 'IDEMPOTENCY_KEY_REUSED, BILL_AMOUNT_MISMATCH, BILLER_DISABLED' })
  pay(
    @CallerAccountId() accountId: string,
    @IdempotencyKey() key: string,
    @Body() body: unknown,
  ): Promise<PaymentResponseDto> {
    return this.payments.pay(accountId, key, parsePay(body));
  }

  @Get(':reference')
  @ApiOperation({ summary: 'One of my payments' })
  @ApiParam({ name: 'reference', example: 'PL-8F3A9C1D2B7E4F60A1B2' })
  @ApiOkResponse({ type: PaymentResponseDto })
  getOne(@CallerAccountId() accountId: string, @Param('reference') reference: string): Promise<PaymentResponseDto> {
    return this.queries.getOwn(accountId, reference);
  }

  @Get()
  @ApiOperation({ summary: 'My payments, newest first' })
  @ApiQuery({ name: 'limit', required: false, description: 'Default 20, maximum 100' })
  @ApiQuery({ name: 'offset', required: false })
  @ApiOkResponse({ type: [PaymentResponseDto] })
  list(
    @CallerAccountId() accountId: string,
    @Query() query: { limit?: string; offset?: string },
  ): Promise<PaymentResponseDto[]> {
    const { limit, offset } = parsePage(query);
    return this.queries.listOwn(accountId, limit, offset);
  }
}
