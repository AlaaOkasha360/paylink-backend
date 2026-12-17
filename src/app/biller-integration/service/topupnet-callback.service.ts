import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { DomainError } from '../../../lib/error/domain.error';
import { SystemClock } from '../../../pkg/clock/clock.port';
import type { ClockPort } from '../../../pkg/clock/clock.port';
import type {
  ApplyBillerResultStatus,
  BillerResultOutcome,
  PaymentResultPort,
} from '../../payment-processing/interface/payment-result.port';
import type {
  TopUpNetCallbackDto,
  TopUpNetCallbackResponseDto,
} from '../dto/topupnet-callback.dto';
import { BillerErrorCode } from '../enum/biller-error-code.enum';
import { BillerCallbackLogRepository } from '../repository/biller-callback-log.repository';

/**
 * Handles asynchronous TopUpNet callbacks:
 *  1. Translates TopUpNet's "success" / "failed" to PayLink's BillerResultOutcome
 *  2. Delegates state transition to PaymentResultPort (avoids circular dependency)
 *  3. Logs EVERY callback attempt — including ignored duplicates (Hard Case 6)
 */
@Injectable()
export class TopUpNetCallbackService {
  private readonly logger = new Logger(TopUpNetCallbackService.name);
  private readonly clock: ClockPort;

  constructor(
    private readonly callbackLogRepo: BillerCallbackLogRepository,
    @Optional()
    @Inject(DI_TOKENS.PAYMENT_RESULT_PORT)
    private readonly paymentResultPort?: PaymentResultPort,
    @Optional() @Inject(DI_TOKENS.CLOCK_PORT) clock?: ClockPort,
  ) {
    this.clock = clock ?? new SystemClock();
  }

  async handleCallback(
    dto: TopUpNetCallbackDto,
  ): Promise<TopUpNetCallbackResponseDto> {
    if (!this.paymentResultPort) {
      throw new DomainError(
        BillerErrorCode.BILLER_UNAVAILABLE,
        'PaymentResultPort is not configured',
      );
    }

    const outcome: BillerResultOutcome =
      dto.status === 'success' ? 'COMPLETED' : 'FAILED';

    const result: ApplyBillerResultStatus =
      await this.paymentResultPort.applyBillerResult({
        reference: dto.reference,
        outcome,
        source: 'CALLBACK',
        billerReference: dto.billerReference,
        reason: dto.reason,
      });

    const isDuplicate = result === 'IGNORED_DUPLICATE';

    this.callbackLogRepo.record({
      billerCode: 'topupnet',
      eventId: dto.eventId,
      paymentReference: dto.reference,
      billerReference: dto.billerReference,
      rawStatus: dto.status,
      applyResult: result,
      isDuplicate,
      rawPayload: {
        eventId: dto.eventId,
        reference: dto.reference,
        billerReference: dto.billerReference,
        status: dto.status,
        reason: dto.reason,
      },
      receivedAt: this.clock.now(),
    });

    if (isDuplicate) {
      this.logger.warn(
        `Ignored duplicate TopUpNet callback for payment ${dto.reference} (eventId=${dto.eventId ?? 'n/a'})`,
      );
    } else {
      this.logger.log(
        `Processed TopUpNet callback for payment ${dto.reference}: outcome=${outcome}, result=${result}`,
      );
    }

    return {
      acknowledged: true,
      reference: dto.reference,
      result,
      duplicate: isDuplicate,
    };
  }
}
