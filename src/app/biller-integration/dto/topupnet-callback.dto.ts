import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { ApplyBillerResultStatus } from '../../payment-processing/interface/payment-result.port';

export type TopUpNetCallbackStatus = 'success' | 'failed';

export class TopUpNetCallbackDto {
  @ApiPropertyOptional({
    description: 'Unique callback event identifier sent by TopUpNet',
    example: 'EVT-PAY-10025',
  })
  eventId?: string;

  @ApiProperty({
    description: 'Unique PayLink payment reference correlated with the top-up',
    example: 'PAY-10025',
  })
  reference!: string;

  @ApiPropertyOptional({
    description: 'TopUpNet provider transaction reference',
    example: 'TOPUP-TX-8001',
  })
  billerReference?: string;

  @ApiProperty({
    description: 'Final asynchronous payment outcome reported by TopUpNet',
    enum: ['success', 'failed'],
    example: 'success',
  })
  status!: TopUpNetCallbackStatus;

  @ApiPropertyOptional({
    description: 'Human-readable failure reason when status is "failed"',
    example: 'Subscriber line is barred',
  })
  reason?: string;
}

export class TopUpNetCallbackResponseDto {
  @ApiProperty({
    description: 'Confirms PayLink received and logged the callback',
    example: true,
  })
  acknowledged!: true;

  @ApiProperty({
    description: 'PayLink payment reference that was processed',
    example: 'PAY-10025',
  })
  reference!: string;

  @ApiProperty({
    description: 'State transition outcome returned by PaymentResultPort',
    enum: ['APPLIED', 'IGNORED_DUPLICATE', 'REJECTED_TRANSITION'],
    example: 'APPLIED',
  })
  result!: ApplyBillerResultStatus;

  @ApiProperty({
    description: 'True when the callback was a duplicate and safely ignored',
    example: false,
  })
  duplicate!: boolean;
}
