# Design Pattern Note: Chain of Responsibility (`fraud-checks` payment rules)

- **Owner:** Member 2 (Hana)
- **Pattern:** Chain of Responsibility
- **Repository folder:** `src/app/fraud-checks/domain/rule/`
  - `fraud-rule.ts` (`FraudRule`, `BaseFraudRule`)
  - `blocked-account.rule.ts`, `amount.rule.ts`, `daily-limit.rule.ts`, `velocity.rule.ts`
  - `fraud-chain.factory.ts` (the order of the rules)
- **Used by:** `FraudCheckService` (the `FraudCheckPort`), called by `PaymentService` before the wallet hold

---

## 1. The Problem

Before money is held, a payment must pass the rules of brief section 2.6, in this order:

1. the account is not blocked,
2. the bill is between 5.00 and 10,000.00 EGP,
3. today's total (fee included) stays within the daily limit: 5,000 EGP for a BASIC account, 30,000 EGP for a VERIFIED one,
4. no more than 5 payments in 60 seconds; the 6th blocks the account for 10 minutes.

All of them must be configurable, each must return its own reason, and the first failing rule decides. Put in one method
this is a long `if` chain that mixes four unrelated rules; a new rule (for example a country rule) means editing it and
re-testing all the others.

---

## 2. Code Before

Commit message `feat: add fraud check service` (red tests first: `test: failing tests for fraud checks`). Hashes: `<HASH_BEFORE_TEST>`, `<HASH_BEFORE_CODE>`.

```ts
private reasonFor({ account, billAmount, totalAmount, activity }: FraudCheckRequest) {
  if (account.status === 'BLOCKED') return 'ACCOUNT_BLOCKED';
  if (billAmount.lessThan(Money.fromDecimalString(this.limits.minSinglePaymentEgp))) return 'SINGLE_PAYMENT_BELOW_MINIMUM';
  if (billAmount.greaterThan(Money.fromDecimalString(this.limits.maxSinglePaymentEgp))) return 'SINGLE_PAYMENT_ABOVE_MAXIMUM';
  if (activity.spentToday.add(totalAmount).greaterThan(account.dailyLimit)) return 'DAILY_LIMIT_EXCEEDED';
  if (activity.velocityBlockedAt) return 'VELOCITY_BLOCKED';
  if (activity.paymentsInWindow >= this.limits.velocityMaxPayments) return 'VELOCITY_EXCEEDED';
  return null;
}
```

---

## 3. AI Refactoring Prompt and Answer Summary

**Prompt** (edit it to match what you really asked if you worded it differently):
> **Role:** senior NestJS engineer practising TDD.
> **Context:** `FraudCheckService.reasonFor` (commit `<HASH_BEFORE_CODE>`) checks four rules with an `if` chain; the tests in `fraud-check.service.spec.ts` pass.
> **Task:** refactor to Chain of Responsibility in `domain/rule/`: a `FraudRule` interface with `setNext` and `handle`, a base class that runs its own check and then passes the request on, one class per rule, and a factory that builds the chain in the required order.
> **Constraints:** `domain/` imports nothing from `lib/config` or NestJS (limits arrive as plain values); the first failing rule wins and its reason is returned unchanged; keep the old tests green.
> **Output:** files by path, one test file per rule and a test of the order.

**Summary of the answer:** `BaseFraudRule.handle` returns `check(request) ?? next?.handle(request) ?? null`, four rule classes and `buildFraudChain(limits)` that links them with `setNext`.

---

## 4. Critique of the AI Answer (what was wrong or risky, and what was fixed)

1. **Fixed: the daily limit came from the caller.** The first version read `account.dailyLimit` that the caller passed in, so a wrong caller could raise the limit. The chain now chooses the limit by `verificationLevel` from configuration (`DailyLimitRule(basicLimit, verifiedLimit)`).
2. **Fixed: the domain imported `lib/config`.** That breaks the rule `domain -> lib/utils only`. The factory now takes a plain `FraudLimits` object of `Money` values; the service reads the configuration.
3. **Fixed: wrong day boundary around daylight saving time.** "Today" is the calendar day in Africa/Cairo; the UTC offset was computed twice and was wrong on a switch day. Corrected in `activity-window.ts` with a test for the switch day.
4. **Fixed: rejected payments were counted incorrectly in the velocity window.** Payments rejected with `ACCOUNT_BLOCKED` or `VELOCITY_BLOCKED` do not count; the block itself is derived from a payment rejected with `VELOCITY_EXCEEDED` in the last 10 minutes.
5. **Fixed: only the order was tested through the service.** Added one test per rule and a test that the first failing rule wins.
6. **Open risk, closed in orchestration:** two requests at the same moment could both read the same activity and both pass the velocity rule. `PaymentService` now takes the account lock and reads the activity, evaluates and holds the funds in one transaction.

**Rejected idea:** one rule class with a list of lambdas. It hides the rule names and the reason each one returns.

---

## 5. Final Code Structure

```ts
export abstract class BaseFraudRule implements FraudRule {
  private next: FraudRule | null = null;
  setNext(next: FraudRule): FraudRule { this.next = next; return next; }
  handle(request: FraudCheckRequest) {
    return this.check(request) ?? this.next?.handle(request) ?? null;
  }
  protected abstract check(request: FraudCheckRequest): FraudRejectionReason | null;
}

first.setNext(new AmountRule(min, max))
     .setNext(new DailyLimitRule(basic, verified))
     .setNext(new VelocityRule(maxPayments));
```

- **TDD Git evidence (not squashed):** `<HASH_BEFORE_TEST>` red, `<HASH_BEFORE_CODE>` green (code before), `<HASH_REFACTOR>` refactor to the chain. Find them with `git log --oneline -- src/app/fraud-checks`.
- **Verification:** `fraud-rules.spec.ts` (one block per rule, boundaries 5.00 / 10,000.00 / the daily limits / the 6th payment, and the order), `fraud-check.service.spec.ts`, `activity-window.spec.ts`; the exact rule text is stored in `payments.failure_reason`, checked in `payment.service.spec.ts`.
- **Decisions:** `docs/design/member2-fraud-decisions.md`.
