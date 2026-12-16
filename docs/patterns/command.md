# Design Pattern Note: Command (`biller-integration` Unknown Retries)

- **Owner:** Member 3 (Abdelsalam)
- **Pattern:** Command
- **Repository folder:** `src/app/biller-integration/command/`
  - `biller-command.interface.ts`
  - `retry-unknown-payment.command.ts`
  - `retry-scheduler.service.ts`

---

## 1. The Problem

When a live biller does not respond within the 10-second timeout (Hard Case 2 / Section 2.5–2.6), the payment enters `Unknown` and funds remain held. PayLink must:

1. Re-query the biller's status endpoint (never resubmit the payment!) up to **3 times** at configurable intervals (**1, 5, and 15 minutes**).
2. Stop retrying as soon as a definitive `COMPLETED` or `FAILED` outcome is returned and report it through `PaymentResultPort` (`source: 'RETRY'`).
3. After the 3rd unresolved query, leave the payment in `Unknown` to wait for nightly reconciliation — **never refunding automatically**.
4. Be deterministically testable without waiting 15 real minutes (via `FakeClock`).

---

## 2. Code Before (Git commit `f4a689a`)

Before refactoring, `src/app/biller-integration/command/unknown-retry.helper.ts` scheduled raw `setTimeout` callbacks directly inside a `for` loop:

```ts
// Excerpt from commit f4a689a (src/app/biller-integration/command/unknown-retry.helper.ts)
export function scheduleUnknownPaymentRetriesProcedural(
  paymentReference: string,
  billerCode: string,
  adapterFactory: BillerAdapterFactoryPort,
  paymentResultPort: PaymentResultPort,
): void {
  const delaysMinutes = [1, 5, 15];
  let resolved = false;

  for (const minutes of delaysMinutes) {
    setTimeout(() => {
      if (resolved) return;
      const adapter = adapterFactory.getAdapter(billerCode);
      void adapter.queryStatus(paymentReference).then((queryRes) => {
        if (queryRes.status === 'COMPLETED' || queryRes.status === 'FAILED') {
          resolved = true;
          return paymentResultPort.applyBillerResult({
            reference: paymentReference,
            outcome: queryRes.status,
            source: 'RETRY',
            billerReference: queryRes.billerReference,
            reason: queryRes.failureReason,
          });
        }
      });
    }, minutes * 60_000);
  }
}
```

Problems with this approach: hardcoded intervals, no inspectable retry queue/history, no idempotency if scheduled twice, and impossible to test deterministically with `FakeClock` (`src/pkg/clock/clock.port.ts`).

---

## 3. AI Refactoring Prompt & Answer Summary

**Structured Prompt:**
> **Role:** Senior backend engineer.
> **Context:** Refactor `scheduleUnknownPaymentRetriesProcedural` into the Command pattern inside `src/app/biller-integration/command/`.
> **Constraints:** Define `BillerCommand<TResult>`, encapsulate each re-query in `RetryUnknownPaymentCommand`, and orchestrate scheduling in `RetrySchedulerService` using `ClockPort` (`FakeClock` in tests) and `PayLinkConfig.billers.unknownRetryIntervalsMinutes` (`[1, 5, 15]`). Only call `adapter.queryStatus()`. Resolve via `PaymentResultPort` (`source: 'RETRY'`). Never auto-refund Unknown payments.
> **Output:** Command interface, command class, scheduler/invoker service, and `FakeClock` unit tests.

**Summary of AI Answer:**
The AI produced `RetryCommand` and `RetryScheduler`, encapsulating each status check as an object with `execute()` and scheduling attempts in memory.

---

## 4. Critique of the AI Answer (What Was Wrong / Risky & Fixed)

1. **Rejected automatic failure/refund after 3 retries (critical financial bug!):** In its initial answer, after attempt #3 returned `UNKNOWN`, the AI called `paymentResultPort.applyBillerResult({ outcome: 'FAILED', reason: 'Max retries exceeded' })` to release the hold.
   - **Why rejected:** Section 2.5 and US-37 explicitly forbid this: *"A payment in Unknown is never refunded automatically: money is only returned once the system is sure the biller did not receive it."* If the biller actually processed the bill, auto-refunding causes PayLink to lose money.
   - **Fix:** After the 3rd unresolved attempt, `RetrySchedulerService` transitions the retry job to `AWAITING_RECONCILIATION`, logs a warning, stops scheduling further queries, and does **not** invoke `PaymentResultPort`.
2. **Fixed clock coupling (`Date.now()`):** The AI used `Date.now()` directly inside the scheduler, breaking deterministic `FakeClock` tests.
   - **Fix:** Injected `ClockPort` via `DI_TOKENS.CLOCK_PORT`, defaulting to `SystemClock` in production and `FakeClock` in Jest tests.
3. **Fixed cumulative vs. anchored intervals:** The AI computed attempt #2 as `1 + 5 = 6 min` and attempt #3 as `6 + 15 = 21 min` instead of `T+1m`, `T+5m`, and `T+15m`.
   - **Fix:** Anchored all retry schedules to `unknownSince + intervalsMinutes[i] * 60_000` so queries fire precisely at 1, 5, and 15 minutes after entering `Unknown`.

---

## 5. Final Code Structure

- `src/app/biller-integration/command/biller-command.interface.ts` — `BillerCommand<TResult>`
- `src/app/biller-integration/command/retry-unknown-payment.command.ts` — `RetryUnknownPaymentCommand`
- `src/app/biller-integration/command/retry-scheduler.service.ts` — `RetrySchedulerService` (Invoker)
- `src/app/biller-integration/command/retry-scheduler.service.spec.ts` — `FakeClock` unit tests verifying `1m / 5m / 15m` schedule, early resolution, and non-auto-refund behavior
- `test/hard-cases/hard-case-2-electroco-timeout.spec.ts` — End-to-end Hard Case 2 test against real ElectroCo mock server
