# Design Pattern Note: Strategy (`fees-commissions` Fee Calculation)

- **Owner:** Member 1 (Sayed)
- **Pattern:** Strategy
- **Repository folder:** `src/app/fees-commissions/domain/strategy/`
  - `fee-strategy.interface.ts`
  - `fixed-fee.strategy.ts`
  - `percentage-fee.strategy.ts`
  - `tiered-fee.strategy.ts`
  - `promotion-fee.strategy.ts`
  - `fee-strategy.resolver.ts`
  - `fee-calculator.ts`

---

## 1. The Problem

PayLink calculates service fees differently for each utility category (brief Section 2.6, FR-16, FR-24):

1. **Electricity and Water:** Fixed `2.50` EGP per payment.
2. **Mobile Top-Up:** `1.5%` of the bill amount, rounded `HALF_UP` to 2 decimal places, with a minimum fee of `1.00` EGP.
3. **Internet:** Tiered — `2.00` EGP for bills up to `200.00` EGP (inclusive), `4.00` EGP above `200.00` EGP (`200.01` EGP and higher).
4. **Promotion Period:** `0.00` EGP for one chosen biller between configurable inclusive start and end dates, overriding the biller's normal fee rule without code changes.

Putting every pricing model inside one procedural `if / else if` function causes two problems:
- **Violates Open/Closed Principle:** adding a new pricing model (for example, capped percentage or progressive multi-bracket fees during the individual lab discussion) requires editing the core calculation function and risking regressions in unrelated billers.
- **Tangles pricing rules with date/promo precedence:** promotion override checks, negative-fee guards, and rounding logic are all mixed into one branchy block that is harder to test and reason about independently.

---

## 2. Code Before (Git commit `d8dbb06`)

Following strict TDD, we first committed failing tests (`a666c62`) and then implemented the simplest passing procedural `if / else` function (`d8dbb06`):

```ts
// Excerpt from commit d8dbb06 (src/app/fees-commissions/domain/strategy/fee-calculator.ts)
export function calculateFeeFromRule(request: FeeCalculationRequest): Money {
  const { billerId, amount, date, rule } = request;

  if (
    rule.isPromoActive &&
    rule.promoBillerId === billerId &&
    rule.promoStartDate &&
    rule.promoEndDate
  ) {
    const day = toIsoDateOnly(date);
    if (day >= rule.promoStartDate && day <= rule.promoEndDate) {
      return Money.zero();
    }
  }

  if (rule.feeModel === FeeModel.FIXED) {
    return Money.fromDecimalString(rule.fixedAmount ?? '0.00');
  } else if (rule.feeModel === FeeModel.PERCENTAGE) {
    const computed = amount.multiplyRateHalfUp(rule.percentageRate ?? '0');
    const minimum = Money.fromDecimalString(rule.minimumFee ?? '0.00');
    return Money.max(computed, minimum);
  } else if (rule.feeModel === FeeModel.TIERED) {
    const threshold = Money.fromDecimalString(rule.tierThreshold ?? '0.00');
    if (amount.lessThanOrEqual(threshold)) {
      return Money.fromDecimalString(rule.tierLowFee ?? '0.00');
    }
    return Money.fromDecimalString(rule.tierHighFee ?? '0.00');
  } else if (rule.feeModel === FeeModel.PROMOTION) {
    return Money.zero();
  }

  throw new Error(`Unsupported fee model: ${String(rule.feeModel)}`);
}
```

---

## 3. AI Refactoring Prompt & Answer Summary

**Structured Prompt:**
> **Role:** Senior NestJS backend engineer practicing clean domain design and TDD.
> **Context:** `src/app/fees-commissions/domain/strategy/fee-calculator.ts` (commit `d8dbb06`) calculates Fixed, Percentage (with min), Tiered, and Promotion fees using an `if/else` chain. All unit tests in `fee-calculator.spec.ts` currently pass.
> **Task:** Refactor into the Strategy pattern inside `src/app/fees-commissions/domain/strategy/` with `FeeStrategy`, `FixedFeeStrategy`, `PercentageFeeStrategy`, `TieredFeeStrategy`, `PromotionFeeStrategy`, and a `FeeStrategyResolver`.
> **Constraints:** Keep `domain/` completely pure (zero TypeORM, NestJS HTTP, or floating-point `number` math — use `Money` from `src/lib/utils/money.ts` only); keep all existing TDD tests green; allow registering new strategies without modifying existing ones.
> **Output:** Strategy files, resolver, updated `fee-calculator.ts`, and extra tests for extensibility and invalid inputs.

**Summary of AI Answer:**
The AI extracted a `FeeStrategy` interface (`readonly model: FeeModel; calculate(request): Money`), four concrete strategy classes (`FixedFeeStrategy`, `PercentageFeeStrategy`, `TieredFeeStrategy`, `PromotionFeeStrategy`), and a `FeeStrategyResolver` backed by a `Map<FeeModel, FeeStrategy>` with a `register()` method so new strategies can be added cleanly.

---

## 4. Critique of the AI Answer (What Was Wrong / Risky & Fixed)

1. **Fixed: promotion precedence would have been skipped for `FIXED` / `PERCENTAGE` / `TIERED` configs.** An initial naïve Strategy lookup keyed only on `rule.feeModel` returns `FixedFeeStrategy` even when `isPromoActive = true` for that biller inside the promo date window, because the underlying service's `feeModel` stays `FIXED` so it automatically resumes after the promotion ends.
   - **Fix:** Gave `PromotionFeeStrategy` an explicit `isApplicable(request)` predicate and made `FeeStrategyResolver.resolve()` check promotion applicability *before* looking up `rule.feeModel`.
2. **Fixed: missing non-negative guards inside individual strategies.** When invoked directly (outside the admin controller), a negative `fixedAmount`, `minimumFee`, or `tierLowFee` would have produced a negative service fee (crediting the customer instead of charging a fee).
   - **Fix:** Added explicit `isNegative()` invariant checks inside `FixedFeeStrategy`, `PercentageFeeStrategy`, and `TieredFeeStrategy`, verified by unit tests.
3. **Rejected: making each strategy an `@Injectable()` Nest provider with TypeORM repository injection.** The AI initially suggested injecting `FeeConfigurationRepository` into each strategy class.
   - **Why rejected:** That violates our module dependency rule (`domain -> lib/utils only`) and makes pure pricing rules depend on database mocks. Keeping strategies as pure TypeScript classes receiving a `FeeRuleConfig` value object preserves 100% deterministic unit tests and clean separation from persistence.

---

## 5. Final Code Structure (Git commit `f161d6d`)

- `src/app/fees-commissions/domain/strategy/fee-strategy.interface.ts` — `FeeStrategy`, `FeeRuleConfig`, `FeeCalculationRequest`
- `src/app/fees-commissions/domain/strategy/fixed-fee.strategy.ts` — `FixedFeeStrategy`
- `src/app/fees-commissions/domain/strategy/percentage-fee.strategy.ts` — `PercentageFeeStrategy` (`HALF_UP` + minimum clamp)
- `src/app/fees-commissions/domain/strategy/tiered-fee.strategy.ts` — `TieredFeeStrategy` (`<= 200.00` vs `> 200.00`)
- `src/app/fees-commissions/domain/strategy/promotion-fee.strategy.ts` — `PromotionFeeStrategy` (inclusive date window + biller check)
- `src/app/fees-commissions/domain/strategy/fee-strategy.resolver.ts` — `FeeStrategyResolver` (`resolve`, `register`, `calculate`)
- `src/app/fees-commissions/domain/strategy/fee-calculator.ts` — thin facade used by `FeesCommissionsService`

```ts
// Excerpt from commit f161d6d (src/app/fees-commissions/domain/strategy/fee-strategy.resolver.ts)
resolve(request: FeeCalculationRequest): FeeStrategy {
  if (this.promotionStrategy.isApplicable(request)) {
    return this.promotionStrategy;
  }

  const strategy = this.strategies.get(request.rule.feeModel);
  if (!strategy) {
    throw new Error(
      `No fee strategy registered for model "${String(request.rule.feeModel)}"`,
    );
  }
  return strategy;
}
```

- **TDD Git Evidence (non-squashed commits):**
  1. `a666c62` — `test(fees): add failing tests for fee calculation and commission rules` (Red)
  2. `d8dbb06` — `feat(fees): implement initial if-else fee calculator` (Green — Code Before)
  3. `f161d6d` — `refactor(fees): apply Strategy pattern to fee calculation` (Refactor — Final Strategy)
- **Verification:**
  - `src/app/fees-commissions/domain/strategy/fee-calculator.spec.ts` — all fee models, exact boundaries (`200.00` vs `200.01`, `50.00`, `33.33`, `133.33`), inclusive promo dates, 40% commission, custom strategy registration, and negative-fee guards
  - `src/app/fees-commissions/service/fees-commissions.service.spec.ts` — DB override + config fallback + live admin update (`PATCH /admin/config/fees`) audited via `AuditPort`
