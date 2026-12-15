import { Inject, Injectable } from '@nestjs/common';
import { DI_TOKENS } from '../../../lib/di/tokens';
import type { ClockPort } from '../../../pkg/clock/clock.port';
import { nextStatus } from '../domain/state/payment-state-machine';
import { PaymentEventType } from '../enum/payment-status.enum';
import type { Payment } from '../model/payment.entity';
import { PaymentRepository } from '../repository/payment.repository';

/** The only place that changes a payment status: validate first, then save with a log line. */
@Injectable()
export class PaymentTransitions {
  constructor(
    private readonly payments: PaymentRepository,
    @Inject(DI_TOKENS.CLOCK_PORT) private readonly clock: ClockPort,
  ) {}

  async apply(
    payment: Payment,
    event: PaymentEventType,
    triggerEvent: string,
    reason: string | null = null,
  ): Promise<void> {
    const fromStatus = payment.status;
    const toStatus = nextStatus(fromStatus, event); // throws before anything changes
    const now = this.clock.now();

    payment.status = toStatus;
    payment.updatedAt = now;
    if (reason) payment.failureReason = reason;

    await this.payments.saveStatus(payment, {
      paymentId: payment.id,
      fromStatus,
      toStatus,
      triggerEvent,
      reason,
      createdAt: now,
    });
  }
}
