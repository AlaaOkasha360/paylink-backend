# Design Pattern Note: State (`payment-processing` payment life cycle)

- **Owner:** Member 2 (Hana)
- **Pattern:** State
- **Repository folder:** `src/app/payment-processing/domain/state/`
  - `payment-state.ts` (abstract `PaymentState` and one class per status)
  - `payment-state.factory.ts`
  - `payment-state-machine.ts` (`nextStatus`, the single entry point)
  - `illegal-transition.error.ts`
- **Used by:** `PaymentTransitions` (the only service that changes a status), `PaymentResultService`, `PaymentService`

---

## 1. The Problem

A payment moves through eight statuses (brief section 2.5):

`Initiated -> FundsHeld | Rejected`, `FundsHeld -> SentToBiller`, `SentToBiller -> Completed | Failed | Unknown`,
`Unknown -> Completed | Failed`, `Failed -> Refunded`.

Three rules make this dangerous to get wrong:

- A payment in `Unknown` is **never refunded automatically**; only a biller answer or reconciliation can move it.
- A duplicate callback or a late settlement row must not move a payment twice (`Completed` must stay `Completed`).
- Any other transition is a bug and must fail loudly, not silently.

Written as one `if / else` function the legal transitions are spread over nested conditions. Adding a status or an event
(for example a `Disputed` status in the live change) means editing the middle of that function, and nothing makes the
compiler or the reader see which transitions a status allows.

---

## 2. Code Before

Commit message `feat: implement payment status transitions` (TDD: the failing tests were committed first as `test: failing tests for the payment state machine`). Run `git log --oneline` and write the two hashes here: `<HASH_BEFORE_TEST>`, `<HASH_BEFORE_CODE>`.

```ts
export function nextStatus(from: PaymentStatus, event: PaymentEventType): PaymentStatus {
  if (from === PaymentStatus.INITIATED) {
    if (event === PaymentEventType.HOLD_FUNDS) return PaymentStatus.FUNDS_HELD;
    if (event === PaymentEventType.REJECT) return PaymentStatus.REJECTED;
  } else if (from === PaymentStatus.FUNDS_HELD) {
    if (event === PaymentEventType.SEND) return PaymentStatus.SENT_TO_BILLER;
  } else if (from === PaymentStatus.SENT_TO_BILLER) {
    if (event === PaymentEventType.CONFIRM) return PaymentStatus.COMPLETED;
    if (event === PaymentEventType.REFUSE) return PaymentStatus.FAILED;
    if (event === PaymentEventType.TIMEOUT) return PaymentStatus.UNKNOWN;
  } else if (from === PaymentStatus.UNKNOWN) {
    if (event === PaymentEventType.CONFIRM) return PaymentStatus.COMPLETED;
    if (event === PaymentEventType.REFUSE) return PaymentStatus.FAILED;
  } else if (from === PaymentStatus.FAILED) {
    if (event === PaymentEventType.RELEASE) return PaymentStatus.REFUNDED;
  }
  throw new IllegalTransitionError(from, event);
}
```

---

## 3. AI Refactoring Prompt and Answer Summary

**Prompt** (structured; edit it to match what you really asked if you worded it differently):
> **Role:** senior NestJS engineer practising TDD.
> **Context:** `payment-state-machine.ts` (commit `<HASH_BEFORE_CODE>`) decides the next status with an `if / else` chain; every test in `payment-state-machine.spec.ts` passes.
> **Task:** refactor to the State pattern in `domain/state/`: one class per status, every event forbidden by default, a status overrides only the events that are legal for it, a factory from status to state, and `nextStatus` kept as the single entry point.
> **Constraints:** `domain/` imports nothing outside `lib/` and its own module; no change to the existing tests; `Unknown` has no path to `Refunded`.
> **Output:** the files by path and the extra tests.

**Summary of the answer:** an abstract `PaymentState` whose seven event methods throw `IllegalTransitionError` by default, concrete states (`InitiatedState`, `FundsHeldState`, `SentToBillerState`, `UnknownState`, `CompletedState`, `FailedState`, `RefundedState`, `RejectedState`) that override only their legal events, `SentToBiller` and `Unknown` sharing an `AwaitingResultState` base for `confirm` and `refuse`, and `paymentStateFor(status)` returning the state object.

---

## 4. Critique of the AI Answer (what was wrong or risky, and what was fixed)

The pattern itself was accepted. The problems were around it, found by a code review and by running the code on PostgreSQL:

1. **Fixed: the service changed the in-memory payment before the save succeeded.** `PaymentTransitions.apply` assigned the new status to the object and then saved; a failed save left the object in a status the database never had. Now the transition is validated first, saved, and the object is updated only after the save (`payment-transitions.service.ts`).
2. **Fixed: a stale `fromStatus` was accepted.** Two requests could read the same status and both save a transition. The update is now `WHERE id = ? AND status = fromStatus` and throws `ConcurrentStatusChangeError` when no row matches. Results are also applied under a row lock (`findByReferenceForUpdate`).
3. **Fixed: nothing in the database stopped a wrong status text.** Added a `CHECK` on the status column (entity and migration).
4. **Fixed: the status change and its log line were not atomic.** `saveStatus` now writes both in one transaction.

**Rejected idea:** a generic transition table (`Map<status, Map<event, status>>`). It is shorter, but the brief asks for the State pattern and the class-per-status form lets a future status carry its own behaviour.

---

## 5. Final Code Structure

- `payment-state.ts`: `PaymentState` with `holdFunds`, `reject`, `send`, `confirm`, `refuse`, `timeout`, `release` (all forbidden by default) and the concrete states.
- `payment-state.factory.ts`: `paymentStateFor(status)`.
- `payment-state-machine.ts`: `nextStatus(from, event)` = `paymentStateFor(from)[event]()`.

```ts
export abstract class PaymentState {
  abstract readonly status: PaymentStatus;
  confirm(): PaymentStatus { return this.forbid(PaymentEventType.CONFIRM); }
  // ...the other events
  private forbid(event: PaymentEventType): never {
    throw new IllegalTransitionError(this.status, event);
  }
}

export class FundsHeldState extends PaymentState {
  readonly status = PaymentStatus.FUNDS_HELD;
  override send() { return PaymentStatus.SENT_TO_BILLER; }
}
```

- **TDD Git evidence (not squashed):** `<HASH_BEFORE_TEST>` red, `<HASH_BEFORE_CODE>` green (code before), `<HASH_REFACTOR>` refactor to State. Find them with `git log --oneline -- src/app/payment-processing/domain/state`.
- **Verification:** `payment-state-machine.spec.ts` checks every legal transition and every illegal pair (including `Unknown -> Refunded`), `payment-transitions.service.spec.ts` checks that a failed save changes nothing, and `typeorm-payment.repository.spec.ts` covers the stale status.
