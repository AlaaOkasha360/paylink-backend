import { Inject, Injectable, Logger } from '@nestjs/common';
import { TransactionRunner } from '../../../lib/db/transaction-runner';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { DomainError } from '../../../lib/error/domain.error';
import type { DomainEventBus } from '../../../lib/event/domain-event-bus.port';
import type { DomainEvent } from '../../../lib/event/domain-events';
import type { ClockPort } from '../../../pkg/clock/clock.port';
import type { WalletPort } from '../../accounts-wallet/interface/accounts-wallet.port';
import { IllegalTransitionError } from '../domain/state/payment-state-machine';
import { PaymentEventType, PaymentStatus } from '../enum/payment-status.enum';
import type {
  ApplyBillerResultInput,
  ApplyBillerResultStatus,
  PaymentResultPort,
} from '../interface/payment-result.port';
import type { Payment } from '../model/payment.entity';
import { PaymentRepository } from '../repository/payment.repository';
import { PaymentTransitions } from './payment-transitions.service';

const SYSTEM_ACTOR = 'SYSTEM';
const DEFAULT_FAILURE_REASON = 'BILLER_REFUSED';

/** The statuses a payment already has once a result of that kind was applied. */
const DONE_STATUSES: Record<ApplyBillerResultInput['outcome'], PaymentStatus[]> = {
  COMPLETED: [PaymentStatus.COMPLETED],
  FAILED: [PaymentStatus.FAILED, PaymentStatus.REFUNDED],
};

/**
 * The single place where a biller result (callback, retry, settlement) changes a payment.
 * Everything happens under the row lock of the payment and in one transaction:
 * a second copy of the same result waits for the first, then finds the work done.
 */
@Injectable()
export class PaymentResultService implements PaymentResultPort {
  private readonly logger = new Logger(PaymentResultService.name);

  constructor(
    private readonly payments: PaymentRepository,
    private readonly transaction: TransactionRunner,
    private readonly transitions: PaymentTransitions,
    @Inject(DI_TOKENS.WALLET_PORT) private readonly wallet: WalletPort,
    @Inject(DI_TOKENS.DOMAIN_EVENT_BUS) private readonly eventBus: DomainEventBus,
    @Inject(DI_TOKENS.CLOCK_PORT) private readonly clock: ClockPort,
  ) {}

  async applyBillerResult(input: ApplyBillerResultInput): Promise<ApplyBillerResultStatus> {
    const outbox: DomainEvent[] = [];

    const status = await this.transaction.run(async () => {
      const payment = await this.payments.findByReferenceForUpdate(input.reference);
      if (!payment) {
        throw new DomainError('PAYMENT_NOT_FOUND', `No payment with reference ${input.reference}`);
      }

      // Checked before anything else, so a duplicate never reaches the wallet.
      if (DONE_STATUSES[input.outcome].includes(payment.status)) {
        this.logger.log(
          `Ignored duplicate ${input.outcome} result for ${input.reference} from ${input.source}`,
        );
        return 'IGNORED_DUPLICATE' as const;
      }

      const trigger = `BILLER_${input.source}`;
      try {
        if (input.outcome === 'COMPLETED') {
          await this.complete(payment, trigger, outbox);
        } else {
          await this.fail(payment, trigger, input.reason ?? DEFAULT_FAILURE_REASON, outbox);
        }
      } catch (error) {
        if (error instanceof IllegalTransitionError) {
          this.logger.warn(`Rejected ${input.outcome} result for ${input.reference}: ${error.message}`);
          return 'REJECTED_TRANSITION' as const;
        }
        throw error;
      }
      return 'APPLIED' as const;
    });

    // After the commit: a broker problem must never undo a payment result.
    for (const event of outbox) await this.eventBus.publish(event);
    return status;
  }

  private async complete(payment: Payment, trigger: string, outbox: DomainEvent[]) {
    await this.transitions.apply(payment, PaymentEventType.CONFIRM, trigger);
    await this.wallet.finalizeCharge(
      payment.walletId,
      payment.billAmount,
      payment.serviceFee,
      payment.agentId,
      payment.paymentReference,
    );
    outbox.push({
      type: 'PaymentCompleted',
      paymentReference: payment.paymentReference,
      accountId: payment.accountId,
      billerCode: payment.billerCode,
      billAmount: payment.billAmount.toDecimalString(),
      serviceFee: payment.serviceFee.toDecimalString(),
      totalAmount: payment.totalAmount.toDecimalString(),
      occurredAt: this.clock.now().toISOString(),
    });
  }

  private async fail(payment: Payment, trigger: string, reason: string, outbox: DomainEvent[]) {
    await this.transitions.apply(payment, PaymentEventType.REFUSE, trigger, reason);
    await this.wallet.releaseHold(
      payment.walletId,
      payment.totalAmount,
      payment.paymentReference,
      SYSTEM_ACTOR,
      reason,
    );
    await this.transitions.apply(payment, PaymentEventType.RELEASE, trigger);
    outbox.push({
      type: 'PaymentFailed',
      paymentReference: payment.paymentReference,
      accountId: payment.accountId,
      billerCode: payment.billerCode,
      totalAmount: payment.totalAmount.toDecimalString(),
      reason,
      occurredAt: this.clock.now().toISOString(),
    });
  }
}
