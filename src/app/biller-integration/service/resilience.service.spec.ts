import { DomainError } from '../../../lib/error/domain.error';
import { FakeClock } from '../../../pkg/clock/clock.port';
import { HttpTimeoutError } from '../../../pkg/http-client/http-client.port';
import { BillerErrorCode } from '../enum/biller-error-code.enum';
import {
  BillerResilienceService,
  BillerTransientError,
} from './resilience.service';

describe('BillerResilienceService', () => {
  let clock: FakeClock;
  let resilience: BillerResilienceService;

  beforeEach(() => {
    clock = new FakeClock(new Date('2026-12-12T10:00:00.000Z'));
    resilience = new BillerResilienceService(undefined, clock);
  });

  it('opens circuit breaker after threshold failures and isolates other billers (NFR-3)', async () => {
    resilience.configureBiller('aquaco', {
      failureThreshold: 2,
      resetTimeoutMs: 30_000,
    });
    resilience.configureBiller('electroco', {
      failureThreshold: 2,
      resetTimeoutMs: 30_000,
    });

    await expect(
      resilience.execute('aquaco', () =>
        Promise.reject(new HttpTimeoutError('http://aquaco/soap/water', 10_000)),
      ),
    ).rejects.toThrow(HttpTimeoutError);

    await expect(
      resilience.execute('aquaco', () =>
        Promise.reject(new BillerTransientError('aquaco', '503 unavailable')),
      ),
    ).rejects.toThrow(BillerTransientError);

    expect(resilience.getSnapshot('aquaco').circuitState).toBe('OPEN');

    // AquaCo fails fast while circuit is OPEN
    await expect(
      resilience.execute('aquaco', () => Promise.resolve('should-not-run')),
    ).rejects.toMatchObject({ code: BillerErrorCode.CIRCUIT_OPEN });

    // ElectroCo remains completely unaffected (CLOSED)
    const electroResult = await resilience.execute('electroco', () =>
      Promise.resolve('electroco-ok'),
    );
    expect(electroResult).toBe('electroco-ok');
    expect(resilience.getSnapshot('electroco').circuitState).toBe('CLOSED');
  });

  it('transitions OPEN -> HALF_OPEN -> CLOSED after resetTimeoutMs via FakeClock', async () => {
    resilience.configureBiller('aquaco', {
      failureThreshold: 1,
      resetTimeoutMs: 30_000,
    });

    await expect(
      resilience.execute('aquaco', () =>
        Promise.reject(new HttpTimeoutError('http://aquaco', 10_000)),
      ),
    ).rejects.toThrow();

    expect(resilience.getSnapshot('aquaco').circuitState).toBe('OPEN');

    // Advance 30s -> HALF_OPEN probe succeeds -> CLOSED
    clock.advanceBySeconds(30);
    const recovered = await resilience.execute('aquaco', () =>
      Promise.resolve('recovered'),
    );
    expect(recovered).toBe('recovered');
    expect(resilience.getSnapshot('aquaco').circuitState).toBe('CLOSED');
    expect(resilience.getSnapshot('aquaco').consecutiveFailures).toBe(0);
  });

  it('re-opens circuit if HALF_OPEN probe fails', async () => {
    resilience.configureBiller('aquaco', {
      failureThreshold: 1,
      resetTimeoutMs: 10_000,
    });

    await expect(
      resilience.execute('aquaco', () =>
        Promise.reject(new Error('ECONNREFUSED')),
      ),
    ).rejects.toThrow();

    clock.advanceBySeconds(10);
    await expect(
      resilience.execute('aquaco', () =>
        Promise.reject(new BillerTransientError('aquaco', 'still down')),
      ),
    ).rejects.toThrow();

    expect(resilience.getSnapshot('aquaco').circuitState).toBe('OPEN');
  });

  it('does NOT open circuit breaker on business-level 4xx DomainErrors', async () => {
    resilience.configureBiller('aquaco', { failureThreshold: 2 });

    for (let i = 0; i < 4; i += 1) {
      await expect(
        resilience.execute('aquaco', () =>
          Promise.reject(
            new DomainError(
              BillerErrorCode.OVERPAYMENT_NOT_ALLOWED,
              'Overpayment rejected',
            ),
          ),
        ),
      ).rejects.toThrow(DomainError);
    }

    expect(resilience.getSnapshot('aquaco').circuitState).toBe('CLOSED');
    expect(resilience.getSnapshot('aquaco').consecutiveFailures).toBe(0);
  });

  it('enforces per-biller bulkhead concurrency limit without blocking other billers', async () => {
    resilience.configureBiller('aquaco', { maxConcurrentRequests: 2 });
    resilience.configureBiller('electroco', { maxConcurrentRequests: 2 });

    let releaseFirst!: () => void;
    let releaseSecond!: () => void;

    const p1 = resilience.execute(
      'aquaco',
      () =>
        new Promise<string>((resolve) => {
          releaseFirst = () => resolve('first');
        }),
    );
    const p2 = resilience.execute(
      'aquaco',
      () =>
        new Promise<string>((resolve) => {
          releaseSecond = () => resolve('second');
        }),
    );

    expect(resilience.getSnapshot('aquaco').inFlight).toBe(2);

    // 3rd concurrent AquaCo request rejected immediately
    await expect(
      resilience.execute('aquaco', () => Promise.resolve('third')),
    ).rejects.toMatchObject({
      code: BillerErrorCode.CONCURRENCY_LIMIT_EXCEEDED,
    });

    // ElectroCo still executes immediately
    expect(
      await resilience.execute('electroco', () => Promise.resolve('fast')),
    ).toBe('fast');

    releaseFirst();
    releaseSecond();
    await expect(Promise.all([p1, p2])).resolves.toEqual(['first', 'second']);
    expect(resilience.getSnapshot('aquaco').inFlight).toBe(0);
  });

  it('supports resetting single or all biller buckets and reading timeout', () => {
    resilience.configureBiller('electroco', { timeoutMs: 8000 });
    expect(resilience.getTimeoutMs('electroco')).toBe(8000);
    expect(resilience.getTimeoutMs('unconfigured')).toBe(10_000);

    resilience.reset('electroco');
    resilience.reset();
    expect(resilience.getSnapshot('electroco').circuitState).toBe('CLOSED');
  });
});
