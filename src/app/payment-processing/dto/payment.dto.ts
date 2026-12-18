import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class InquireDto {
  @ApiProperty({ example: 'electroco' }) billerCode: string;
  @ApiProperty({ enum: ['ELECTRICITY', 'WATER', 'MOBILE', 'INTERNET'] }) serviceType: string;
  @ApiProperty({ example: 'METER-1001', description: 'Meter number, phone number, and so on' }) billIdentifier: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } }) fields?: Record<string, string>;
}

export class PayDto extends InquireDto {
  @ApiProperty({ example: '350.00', description: 'The bill amount from the inquiry' }) amount: string;
}

export class ReasonDto {
  @ApiProperty({ example: 'Suspicious activity reported by the customer' }) reason: string;
}

export class InquiryResponseDto {
  @ApiProperty() billIdentifier: string;
  @ApiProperty({ example: '350.00' }) billAmount: string;
  @ApiProperty({ example: '2.50' }) serviceFee: string;
  @ApiProperty({ example: '352.50' }) totalAmount: string;
  @ApiPropertyOptional() customerName?: string;
  @ApiPropertyOptional() expiresAt?: string;
}

export class PaymentResponseDto {
  @ApiProperty() paymentReference: string;
  @ApiProperty({ enum: ['INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'COMPLETED', 'FAILED', 'UNKNOWN', 'REJECTED', 'REFUNDED'] })
  status: string;
  @ApiProperty() billerCode: string;
  @ApiProperty() billIdentifier: string;
  @ApiProperty() billAmount: string;
  @ApiProperty() serviceFee: string;
  @ApiProperty() totalAmount: string;
  @ApiProperty({ nullable: true, description: 'For a rejected payment: the exact rule that rejected it' }) failureReason: string | null;
  @ApiProperty() createdAt: string;
  @ApiProperty() updatedAt: string;
}

export class StatusHistoryDto {
  @ApiProperty({ nullable: true }) fromStatus: string | null;
  @ApiProperty() toStatus: string;
  @ApiProperty() triggerEvent: string;
  @ApiProperty({ nullable: true }) reason: string | null;
  @ApiProperty() createdAt: string;
}

export class SupportPaymentResponseDto extends PaymentResponseDto {
  @ApiProperty() accountId: string;
  @ApiProperty({ type: [StatusHistoryDto] }) history: StatusHistoryDto[];
}

export class AccountStatusResponseDto {
  @ApiProperty() accountId: string;
  @ApiProperty({ enum: ['ACTIVE', 'BLOCKED'] }) status: string;
}
