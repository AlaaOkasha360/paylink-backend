# ADR 0001: Architecture style: modular monolith with ports

- **Status:** Accepted (Phase 1 design, built in Phase 2)
- **Date:** 2026-12-16
- **Deciders:** Architecture lead (Member 4) with the team

## Context

PayLink must hold money correctly (no double charge, no negative balance), talk to three billers with very different protocols, and absorb change: a new biller, or ElectroCo API v2, must touch only the integration code. We are four students with about two weeks of implementation time and one laptop as the deployment target.

## Decision drivers

1. **Correctness of money:** a payment's hold, ledger entries and audit record must commit in one database transaction.
2. **Modifiability:** adding a biller or upgrading ElectroCo changes only `src/app/biller-integration/adapter/<biller>/` (NFR-4).
3. **Team size and time:** something four people can build, test and run in docker compose in two weeks.
4. **Testability:** each module testable on its own with mocks (70% coverage gate).

## Options

| | **A. Modular monolith with ports** (chosen) | B. Microservices | C. Classic layered app without module boundaries |
|---|---|---|---|
| Money in one transaction | ✅ one process, one PostgreSQL | ❌ needs sagas or 2-phase commit across services | ✅ |
| Change isolation | ✅ modules only see each other's `interface/` ports | ✅ strongest (separate deployables) | ❌ any service can query any table |
| Effort / ops for 4 people | ✅ one app image, one pipeline | ❌ one pipeline, DB and health check per service | ✅ lowest at first |
| Independent scaling / failure | ⚠️ the app scales and fails as one unit | ✅ | ❌ |
| Path to evolve | ✅ a module can be split later behind its port | n/a | ❌ hard to untangle |

## Decision

**Option A.** One NestJS application, one feature module per business area under `src/app/<feature>/` (accounts-wallet, biller-catalog, fees-commissions, audit, reconciliation, payment-processing, fraud-checks, biller-integration, notifications, health). Inside each module, layers: `controller → service → repository → model`, with pure rules in `domain/`.

Modules talk to each other **only through ports** (`src/app/<module>/interface/*.port.ts`), injected with tokens from `src/lib/di/tokens.ts`. A module never imports another module's service, repository or model. Shared code lives in `src/lib/` (config, db, events, Money) and `src/pkg/` (broker, SMS/email/push, HTTP client, clock).

## Consequences

**Positive**
- Hold + ledger + audit commit atomically in one PostgreSQL transaction.
- The ElectroCo v2 change touched only `adapter/electroco/` (`docs/report/electroco-v2-proof.md`).
- One image to build and deploy, so CI and local deployment stay simple.
- Ports make modules easy to unit-test with fakes.

**Negative**
- One process: a crash or a memory leak in any module stops all of them, and the whole app scales as one unit.
- The boundaries are a convention. Nothing in the compiler stops a forbidden import; only code review does.
- Notifications and Reconciliation are evolved to run through RabbitMQ ([ADR 0002](0002-module-communication.md)). They are still in the same process, so they don't yet get independent scaling.

## How we verify it

- **Dependency rule:** enforced in review (CODEOWNERS requests the owner of every module touched). It is listed in the README and the PR template.
- **Change isolation:** `git diff --name-only` for the ElectroCo v2 PR lists only `adapter/electroco/` files (plus the mock and configuration), and the `hard-case-8-add-new-biller` test adds a biller without touching other modules.
