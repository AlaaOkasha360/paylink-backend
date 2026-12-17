import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PayLinkConfig } from '../../../lib/config/app.config';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { SystemClock } from '../../../pkg/clock/clock.port';
import type { ClockPort } from '../../../pkg/clock/clock.port';
import type { PaymentResultPort } from '../../payment-processing/interface/payment-result.port';
import type { BillerAdapterFactoryPort } from '../interface/biller-adapter.port';
import {
  RetryCommandExecutionResult,
  RetryUnknownPaymentCommand,
} from './retry-unknown-payment.command';

export type RetryJobState =
  | 'SCHEDULED'
  | 'RESOLVED'
  | 'AWAITING_RECONCILIATION';

export interface RetryJobStatus {
  paymentReference: string;
  billerCode: string;
  unknownSince: Date;
  attemptsCompleted: number;
  maxAttempts: number;
  state: RetryJobState;
  nextScheduledAt: Date | null;
  history: RetryCommandExecutionResult[];
}

interface ActiveRetryJob {
  paymentReference: string;
  billerCode: string;
  unknownSince: Date;
  attemptsCompleted: number;
  state: RetryJobState;
  pendingCommand: RetryUnknownPaymentCommand | null;
  history: RetryCommandExecutionResult[];
}

/**
 * Invoker / Scheduler for RetryUnknownPaymentCommand objects.
 * Re-queries Unknown payments at configured intervals (default: 1, 5, and 15
 * minutes after becoming Unknown) using an injectable ClockPort (FakeClock in tests).
 * After the 3rd unresolved query, the payment stays Unknown and waits for
 * nightly reconciliation — never refunded automatically.
 */
@Injectable()
export class RetrySchedulerService {
  private readonly logger = new Logger(RetrySchedulerService.name);
  private readonly intervalsMinutes: number[];
  private readonly clock: ClockPort;
  private readonly jobs = new Map<string, ActiveRetryJob>();

  constructor(
    @Inject(DI_TOKENS.BILLER_ADAPTER_FACTORY)
    private readonly adapterFactory: BillerAdapterFactoryPort,
    @Optional()
    @Inject(DI_TOKENS.PAYMENT_RESULT_PORT)
    private readonly paymentResultPort?: PaymentResultPort,
    @Optional()
    @Inject(DI_TOKENS.CLOCK_PORT)
    clock?: ClockPort,
    @Optional()
    configService?: ConfigService,
  ) {
    const billers = configService?.get<PayLinkConfig['billers']>('billers');
    const configured = billers?.unknownRetryIntervalsMinutes;
    this.intervalsMinutes =
      configured && configured.length > 0 ? [...configured] : [1, 5, 15];
    this.clock = clock ?? new SystemClock();
  }

  scheduleForUnknownPayment(
    paymentReference: string,
    billerCode: string,
  ): RetryJobStatus {
    const existing = this.jobs.get(paymentReference);
    if (existing) {
      return this.toJobStatus(existing);
    }

    const unknownSince = this.clock.now();
    const firstScheduledAt = new Date(
      unknownSince.getTime() + this.intervalsMinutes[0] * 60_000,
    );

    const firstCommand = new RetryUnknownPaymentCommand(
      paymentReference,
      billerCode,
      1,
      firstScheduledAt,
      this.adapterFactory,
      this.paymentResultPort,
      () => this.clock.now(),
    );

    const job: ActiveRetryJob = {
      paymentReference,
      billerCode,
      unknownSince,
      attemptsCompleted: 0,
      state: 'SCHEDULED',
      pendingCommand: firstCommand,
      history: [],
    };
    this.jobs.set(paymentReference, job);

    return this.toJobStatus(job);
  }

  async processDueRetries(): Promise<RetryCommandExecutionResult[]> {
    const nowMs = this.clock.now().getTime();
    const results: RetryCommandExecutionResult[] = [];

    for (const job of this.jobs.values()) {
      if (job.state !== 'SCHEDULED' || !job.pendingCommand) {
        continue;
      }
      if (job.pendingCommand.scheduledAt.getTime() > nowMs) {
        continue;
      }

      const command = job.pendingCommand;
      job.pendingCommand = null;

      const execResult = await command.execute();
      job.attemptsCompleted += 1;
      job.history.push(execResult);
      results.push(execResult);

      if (execResult.resolved) {
        job.state = 'RESOLVED';
        this.logger.log(
          `Retry #${execResult.attemptNumber} resolved Unknown payment ${job.paymentReference} -> ${execResult.queryStatus}`,
        );
        continue;
      }

      const nextIndex = job.attemptsCompleted;
      if (nextIndex < this.intervalsMinutes.length) {
        const nextScheduledAt = new Date(
          job.unknownSince.getTime() +
            this.intervalsMinutes[nextIndex] * 60_000,
        );
        job.pendingCommand = new RetryUnknownPaymentCommand(
          job.paymentReference,
          job.billerCode,
          nextIndex + 1,
          nextScheduledAt,
          this.adapterFactory,
          this.paymentResultPort,
          () => this.clock.now(),
        );
      } else {
        job.state = 'AWAITING_RECONCILIATION';
        this.logger.warn(
          `Payment ${job.paymentReference} remained Unknown after ${job.attemptsCompleted} retries; awaiting nightly reconciliation (no automatic refund).`,
        );
      }
    }

    return results;
  }

  getJobStatus(paymentReference: string): RetryJobStatus | undefined {
    const job = this.jobs.get(paymentReference);
    return job ? this.toJobStatus(job) : undefined;
  }

  getPendingCommands(): RetryUnknownPaymentCommand[] {
    const pending: RetryUnknownPaymentCommand[] = [];
    for (const job of this.jobs.values()) {
      if (job.state === 'SCHEDULED' && job.pendingCommand) {
        pending.push(job.pendingCommand);
      }
    }
    return pending;
  }

  clear(): void {
    this.jobs.clear();
  }

  private toJobStatus(job: ActiveRetryJob): RetryJobStatus {
    return {
      paymentReference: job.paymentReference,
      billerCode: job.billerCode,
      unknownSince: new Date(job.unknownSince.getTime()),
      attemptsCompleted: job.attemptsCompleted,
      maxAttempts: this.intervalsMinutes.length,
      state: job.state,
      nextScheduledAt: job.pendingCommand
        ? new Date(job.pendingCommand.scheduledAt.getTime())
        : null,
      history: [...job.history],
    };
  }
}
