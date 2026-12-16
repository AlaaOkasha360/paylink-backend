import { Inject, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PayLinkConfig } from '../../../lib/config/app.config';
import { DI_TOKENS } from '../../../lib/di/tokens';
import { DomainError } from '../../../lib/error/domain.error';
import { SystemClock } from '../../../pkg/clock/clock.port';
import type { ClockPort } from '../../../pkg/clock/clock.port';
import { HttpTimeoutError } from '../../../pkg/http-client/http-client.port';
import {
  BillerErrorCode,
  CircuitBreakerState,
} from '../enum/biller-error-code.enum';

export interface BillerResilienceOptions {
  maxConcurrentRequests?: number;
  failureThreshold?: number;
  resetTimeoutMs?: number;
  timeoutMs?: number;
}

export interface BillerResilienceSnapshot {
  billerCode: string;
  circuitState: CircuitBreakerState;
  inFlight: number;
  maxConcurrentRequests: number;
  consecutiveFailures: number;
  openedUntil: Date | null;
}

interface BillerBucket {
  inFlight: number;
  maxConcurrentRequests: number;
  failureThreshold: number;
  resetTimeoutMs: number;
  timeoutMs: number;
  circuitState: CircuitBreakerState;
  consecutiveFailures: number;
  openedUntilMs: number | null;
}

/**
 * Thrown by adapters on upstream 5xx / transport outages so the circuit breaker
 * counts them as infrastructure failures without tripping on business refusals.
 */
export class BillerTransientError extends DomainError {
  constructor(billerCode: string, message: string) {
    super(BillerErrorCode.BILLER_UNAVAILABLE, `[${billerCode}] ${message}`);
    this.name = 'BillerTransientError';
  }
}

/**
 * Per-biller resilience guard implementing:
 *  - Isolated non-blocking bulkhead (concurrency limit per biller)
 *  - Isolated circuit breaker per biller (NFR-3: an AquaCo outage must not stop ElectroCo)
 *  - Configurable timeout retrieval (default 10s from PayLinkConfig)
 */
@Injectable()
export class BillerResilienceService {
  private readonly buckets = new Map<string, BillerBucket>();
  private readonly defaultTimeoutMs: number;
  private readonly clock: ClockPort;

  constructor(
    @Optional() private readonly configService?: ConfigService,
    @Optional() @Inject(DI_TOKENS.CLOCK_PORT) clock?: ClockPort,
  ) {
    const billerConfig =
      this.configService?.get<PayLinkConfig['billers']>('billers');
    this.defaultTimeoutMs = (billerConfig?.timeoutSeconds ?? 10) * 1000;
    this.clock = clock ?? new SystemClock();
  }

  configureBiller(
    billerCode: string,
    options: BillerResilienceOptions = {},
  ): void {
    const key = billerCode.trim().toLowerCase();
    const existing = this.buckets.get(key);
    this.buckets.set(key, {
      inFlight: existing?.inFlight ?? 0,
      maxConcurrentRequests: options.maxConcurrentRequests ?? 400,
      failureThreshold: options.failureThreshold ?? 5,
      resetTimeoutMs: options.resetTimeoutMs ?? 30_000,
      timeoutMs: options.timeoutMs ?? this.defaultTimeoutMs,
      circuitState: existing?.circuitState ?? 'CLOSED',
      consecutiveFailures: existing?.consecutiveFailures ?? 0,
      openedUntilMs: existing?.openedUntilMs ?? null,
    });
  }

  getTimeoutMs(billerCode: string): number {
    return this.getOrCreateBucket(billerCode).timeoutMs;
  }

  getSnapshot(billerCode: string): BillerResilienceSnapshot {
    const key = billerCode.trim().toLowerCase();
    const bucket = this.getOrCreateBucket(key);
    return {
      billerCode: key,
      circuitState: bucket.circuitState,
      inFlight: bucket.inFlight,
      maxConcurrentRequests: bucket.maxConcurrentRequests,
      consecutiveFailures: bucket.consecutiveFailures,
      openedUntil:
        bucket.openedUntilMs !== null ? new Date(bucket.openedUntilMs) : null,
    };
  }

  reset(billerCode?: string): void {
    if (billerCode) {
      const key = billerCode.trim().toLowerCase();
      const bucket = this.buckets.get(key);
      if (bucket) {
        bucket.circuitState = 'CLOSED';
        bucket.consecutiveFailures = 0;
        bucket.openedUntilMs = null;
        bucket.inFlight = 0;
      }
      return;
    }

    for (const bucket of this.buckets.values()) {
      bucket.circuitState = 'CLOSED';
      bucket.consecutiveFailures = 0;
      bucket.openedUntilMs = null;
      bucket.inFlight = 0;
    }
  }

  /**
   * Execute an async biller call inside the biller's isolated bulkhead and
   * circuit breaker. Business errors (4xx DomainErrors) pass through without
   * opening the circuit; timeouts and BillerTransientError / network errors
   * count toward opening the breaker.
   */
  async execute<T>(
    billerCode: string,
    operation: (timeoutMs: number) => Promise<T>,
  ): Promise<T> {
    const key = billerCode.trim().toLowerCase();
    const bucket = this.getOrCreateBucket(key);
    const nowMs = this.clock.now().getTime();

    if (bucket.circuitState === 'OPEN') {
      if (bucket.openedUntilMs !== null && nowMs < bucket.openedUntilMs) {
        throw new DomainError(
          BillerErrorCode.CIRCUIT_OPEN,
          `Biller "${key}" circuit breaker is open`,
        );
      }
      bucket.circuitState = 'HALF_OPEN';
    }

    if (bucket.inFlight >= bucket.maxConcurrentRequests) {
      throw new DomainError(
        BillerErrorCode.CONCURRENCY_LIMIT_EXCEEDED,
        `Biller "${key}" concurrency limit (${bucket.maxConcurrentRequests}) exceeded`,
      );
    }

    bucket.inFlight += 1;
    try {
      const result = await operation(bucket.timeoutMs);
      this.recordSuccess(bucket);
      return result;
    } catch (error) {
      if (this.isTransientFailure(error)) {
        this.recordFailure(bucket);
      }
      throw error;
    } finally {
      bucket.inFlight = Math.max(0, bucket.inFlight - 1);
    }
  }

  private isTransientFailure(error: unknown): boolean {
    if (error instanceof HttpTimeoutError) {
      return true;
    }
    if (error instanceof BillerTransientError) {
      return true;
    }
    if (error instanceof DomainError) {
      return false;
    }
    // Network errors (ECONNREFUSED, fetch TypeError, socket hang up, etc.)
    return true;
  }

  private recordSuccess(bucket: BillerBucket): void {
    bucket.consecutiveFailures = 0;
    bucket.circuitState = 'CLOSED';
    bucket.openedUntilMs = null;
  }

  private recordFailure(bucket: BillerBucket): void {
    bucket.consecutiveFailures += 1;
    if (
      bucket.circuitState === 'HALF_OPEN' ||
      bucket.consecutiveFailures >= bucket.failureThreshold
    ) {
      bucket.circuitState = 'OPEN';
      bucket.openedUntilMs =
        this.clock.now().getTime() + bucket.resetTimeoutMs;
    }
  }

  private getOrCreateBucket(billerCode: string): BillerBucket {
    const key = billerCode.trim().toLowerCase();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = {
        inFlight: 0,
        maxConcurrentRequests: 400,
        failureThreshold: 5,
        resetTimeoutMs: 30_000,
        timeoutMs: this.defaultTimeoutMs,
        circuitState: 'CLOSED',
        consecutiveFailures: 0,
        openedUntilMs: null,
      };
      this.buckets.set(key, bucket);
    }
    return bucket;
  }
}
