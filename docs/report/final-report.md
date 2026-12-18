# PayLink Backend — Phase 2 Final System Report

- **Project:** PayLink Bill-Payment & Digital Wallet Backend (Advanced Software Engineering — Year Work Project, Phase 2 Final)
- **Repository:** `https://github.com/AlaaOkasha360/paylink-backend` · **Tag:** `final`
- **Stack (fixed from Phase 1):** NestJS 12 (TypeScript, Node 24), PostgreSQL 16, TypeORM, RabbitMQ 4, Jest, oxlint, k6, Docker Compose, GitHub Actions
- **Submission Date:** Friday, 18 December 2026

---

## 1. Team & Rotated Phase 2 Lead Roles

Per Brief Section 7, leadership roles rotated between Phase 1 and Phase 2:

| Member | GitHub | Phase 1 Lead Role | Phase 2 Lead Role (Rotated) | Modules & Deliverables Owned |
|---|---|---|---|---|
| **Member 1 — Sayed Mamdouh** | `@sayed260` | Requirements Lead | **Quality & DevOps Lead** | `accounts-wallet`, `biller-catalog`, `fees-commissions`, `audit`, `reconciliation`, 12-table migration, `Money` utility, draft report assembly |
| **Member 2 — Hana Ahmed** | `@HANA-AHMEDD` | Requirements & NFRs | **Payment Engine Lead** | `payment-processing`, `fraud-checks`, support APIs, `PaymentResultPort`, migration for payment columns |
| **Member 3 — Mohammed Abdelsalam** | `@3bsa1am` | Architecture Lead | **Requirements & Product Lead** | `biller-integration`, 3 mock billers, ElectroCo API v2 change request, hard-case traceability, final integration & QA, 8-min demo |
| **Member 4 — Alaa Okasha** | `@AlaaOkasha360` | DevOps Lead | **Architecture Lead** | `notifications`, `health`, `src/pkg/` providers & RabbitMQ broker, Docker/CI/CD, 3 ADRs, k6 load test, quality & deployment docs |

---

## 2. Executive Summary & Requirements Coverage

PayLink meets or exceeds every minimum requirement in Sections 3 and 4 of the Student Brief:

| Requirement (Brief) | Target | Delivered |
|---|---|---|
| Feature modules (§3.1) | ≥ 6 | **10** (`accounts-wallet`, `audit`, `biller-catalog`, `biller-integration`, `fees-commissions`, `fraud-checks`, `health`, `notifications`, `payment-processing`, `reconciliation`) |
| Relational database (§3.4) | ≥ 10 tables + migrations | **12 tables** across 2 TypeORM migrations (auto-applied on Docker start via `DB_MIGRATIONS_RUN=true`) |
| REST API + OpenAPI (§3.4) | ≥ 20 endpoints | **29 REST endpoints** documented with Swagger/OpenAPI at `/docs` (`/docs-json`) |
| Functional requirements (§3.2) | All `Must` + key `Should` | **FR-1–FR-26** implemented (including FR-6 biller & individual service CRUD, FR-17 agent payments + 40% commission, FR-22 SMS and push messages, FR-24 runtime fee & limit updates). `FR-27`, `FR-28`, and `NetCo` are optional (`Could`). |
| Mock billers (§2.4) | ≥ 3 distinct formats | **3** standalone zero-dep mock servers (`ElectroCo` REST JSON v1/v2, `AquaCo` SOAP XML, `TopUpNet` async callback REST) with `/__control/*` fault injection |
| Design patterns (§4.3) | ≥ 5 with critique notes | **6** (`Strategy`, `State`, `Chain of Responsibility`, `Adapter + Factory`, `Command`, `Observer`) |
| TDD evidence (§4.2) | ≥ 3 features | **4** features with unsquashed Red → Green → Refactor commit history |
| Test coverage & hard cases (§4.2) | ≥ 70% lines, 8/8 | **58 suites / 336 tests passed**, **0 lint warnings/errors**, **96.92% line coverage**, **8/8 hard cases** automated |
| Simple client (§3.4) | Web page or CLI | Swagger UI (`/docs`) **and** zero-dependency CLI (`scripts/paylink-cli.mjs`) |
| Prompt log (§4.10) | ≥ 5 new (≥ 5 fixed/rejected) | **17 Phase 2 entries** (10 fixed, 7 rejected / rejected & fixed; **28 total** across Phases 1–2) |

---

## 3. Architecture Overview, ADRs & Event-Driven Evolution

PayLink is structured as a **modular monolith with explicit port boundaries** (`src/app/<feature>/`, `interface/*.port.ts`, DI tokens in `src/lib/di/tokens.ts`) running against PostgreSQL 16. Each module exposes only its `interface/` port; cross-module imports of `service`, `repository`, or `model` are forbidden. **Notifications** and **Reconciliation** run asynchronously over **RabbitMQ 4** inside `docker-compose.yml`.

```mermaid
flowchart LR
  client([Customer / Agent / Admin / Support]) -->|REST + OpenAPI /docs| API
  subgraph API[PayLink NestJS Modular Monolith]
    PP[payment-processing] -->|WalletPort / AccountPort| AW[accounts-wallet]
    PP -->|FeeCalculatorPort| FC[fees-commissions]
    PP -->|FraudCheckPort| FR[fraud-checks]
    PP -->|BillerCatalogPort| BC[biller-catalog]
    PP -->|BillerAdapter / RetryScheduler| BI[biller-integration]
    BI -->|PaymentResultPort| PP
    RE[reconciliation] -->|PaymentResultPort| PP
    AW & BC & FC & FR & RE -->|AuditPort| AU[audit]
    NO[notifications] -->|AccountContactPort| AW
  end
  PP -- PaymentCompleted / Failed / Unknown --> MQ[(RabbitMQ: paylink.events)]
  RE -- SettlementUploaded --> MQ
  MQ -->|paylink.notifications.*| NO
  MQ -->|paylink.reconciliation.SettlementUploaded| RE
  BI <--> BILLERS[ElectroCo / AquaCo / TopUpNet Mocks]
  API --- DB[(PostgreSQL 16 — 12 Tables)]
```

### Summary of Architecture Decision Records (`docs/adr/`)

| ADR | Decision | Alternatives Compared | Key Trade-offs |
|---|---|---|---|
| **ADR 0001** (`0001-architecture-style.md`) | **Modular monolith with ports** (`src/app/<feature>/`, `interface/*.port.ts`, `DI_TOKENS`) | Microservices; classic layered app without module boundaries | Keeps wallet hold, double-entry ledger, and audit log inside one atomic PostgreSQL transaction and isolates biller changes without distributed-transaction overhead. Accepts a single deployable process and code-review-enforced boundaries. |
| **ADR 0002** (`0002-module-communication.md`) | **Synchronous ports** for commands/queries + **Domain Events over RabbitMQ** (`EVENT_BUS_DRIVER=memory\|rabbitmq`) | Synchronous-only calls; event-driven everywhere | Decouples payments from SMS outages (Hard Case 5) and gives Notifications and Reconciliation durable queues (`paylink.<consumer>.<Event>`). Accepted risk: no transactional outbox yet if RabbitMQ is down at publish time (publish times out, logs, and never fails the payment). |
| **ADR 0003** (`0003-data-ownership.md`) | **Single PostgreSQL DB with strict per-module table ownership** (12 tables) | Shared unrestricted schema; database-per-module | Prevents bypassing ledger/audit invariants and keeps personal data (`phone`, `locale`) inside `accounts` behind `AccountContactPort`, enforced by `CODEOWNERS` and PR reviews. |

### Event-Driven Evolution (Notifications & Reconciliation)
- **Notifications** subscribes via `PaymentCompletedObserver`, `PaymentFailedObserver`, and `PaymentUnknownObserver` (consumer `'notifications'`) to durable RabbitMQ queues `paylink.notifications.Payment{Completed,Failed,Unknown}`.
- **Reconciliation** publishes `SettlementUploaded` when an operator uploads a CSV settlement file and subscribes via `SettlementUploadedObserver` (consumer `'reconciliation'`) to durable queue `paylink.reconciliation.SettlementUploaded`.
- Both switch between `InMemoryDomainEventBus` (Jest/CI) and `RabbitMqDomainEventBus` (Docker Compose) purely via `EVENT_BUS_DRIVER` with zero business-logic edits.

### Dependency Rules
```text
controller  -> service, dto
service     -> repository, domain, other modules' interface/ (via DI tokens), lib, pkg
repository  -> model, lib/db
domain      -> lib/utils only (pure)
lib         -> nothing from app or pkg
pkg         -> lib only
```

---

## 4. Quality Analysis: Performance, Availability & Modifiability

*(Full standalone document: `docs/deployment/quality-analysis.md`)*

### Performance (NFR-2: 100 payments/sec sustained for 60 s)

| Step | Cost | Design Response |
|---|---|---|
| **Biller call** | ElectroCo < 1 s, **AquaCo 2–4 s**, TopUpNet async | Non-blocking HTTP (`FetchHttpClient`) and a separate concurrency bulkhead (400 in-flight) per biller. At 100/s, AquaCo alone requires 200–400 concurrent requests. |
| **Wallet hold / charge** | Row lock on one wallet per payment | Locks are per wallet (`SELECT ... FOR UPDATE`), so different customers do not block each other. The load test spreads payments round-robin across **1,200 wallets** (`ceil(6000 / 5)`) so each wallet stays within the real `5/60 s` velocity rule and `5,000 EGP` basic daily limit. |
| **Database** | Multiple writes per payment (payment, status log, ledger, audit) | Short transactions; external biller calls always execute **outside** DB transactions. Ledger and audit commit together. |
| **Notifications** | SMS and push, each with up to 3 attempts | Off the request path: payment publishes a domain event after commit and returns immediately. |

- **Measured:** 6,000 of 6,000 payments completed at 100/s for 60 s, 0% errors, p95 322 ms (Section 8).
- **Likely bottlenecks:** TypeORM's default PostgreSQL connection pool (10 connections; one per payment since PR #28, see Section 8), AquaCo's 2–4 s response time if traffic shifts to water bills, and single-laptop CPU/RAM.

### Availability & Resilience (NFR-3)

| Failure Mode | Impact | Implemented Mitigation |
|---|---|---|
| **One biller down or slow** | Only that biller's payments fail or become `Unknown` | Per-biller 10 s timeout, circuit breaker (ignoring 4xx business refusals), and bulkhead (0 failures on ElectroCo during an AquaCo outage). `Unknown` payments are re-queried at 1, 5, and 15 min and never refunded on a timeout. They become `Failed` and the hold is released only on a biller refusal, or when a finished day's settlement file does not list them. |
| **SMS provider down** | Payment still completes; push still arrives | Each channel is tried 3 times asynchronously, then marked `UNDELIVERED` (Hard Case 5). |
| **RabbitMQ down** | Payments continue; events during outage are logged as lost | `publish()` has a 2 s timeout and never throws; `/health` returns `503`; automatic reconnect. Transactional outbox is noted as future work. |
| **PostgreSQL down** | No payments (by design: no money movement without the ledger) | `/health` returns `503`. |
| **App crash / bad release** | Brief downtime until restart or rollback | `restart: unless-stopped`; `scripts/deploy.sh` checks `/health` and automatically rolls back to the previous image on failure. |
| **Laptop off** | Full outage | Single point of failure; accepted for a local course deployment (see Section 8). |

### Modifiability (NFR-4)
- **ElectroCo API v2** (renamed routes/fields, piasters, HMAC-SHA256 signing) changed **only** `src/app/biller-integration/adapter/electroco/` in `src/` (see Section 7).
- **Adding a new biller** = one new adapter folder + registration in `BillerAdapterFactory` + configuration (`hard-case-8-add-new-biller.spec.ts`).
- **Adding a notification channel or reaction** = a new provider in `src/pkg/` or a new observer subscribing to an existing event; payment orchestration is untouched.
- **Adding a fee rule or fraud rule** = a new `FeeStrategy` class or `BaseFraudRule` class in the chain without editing existing rules.
- **Trade-off:** More files (ports, tokens, adapters) and indirection than a monolithic service; boundaries are enforced via `CODEOWNERS` and PR review rather than a separate package compiler.

---

## 5. Design Pattern Catalogue & Folder Mapping

Full notes (problem, code before, structured AI refactoring prompt & answer, engineering critique, and final code) live in `docs/patterns/`.

| Pattern | Owner | Repository Folder(s) | Real Problem Solved | Note File |
|---|---|---|---|---|
| **Strategy** | Member 1 (Sayed) | `src/app/fees-commissions/domain/strategy/` | Fixed (`2.50`), percentage (`1.5%`, min `1.00`), tiered (`2.00`/`4.00` at `200.00`), and promotion (`0.00`) fees without `if/else` chains; pure `Money` math | `docs/patterns/strategy.md` |
| **State** | Member 2 (Hana) | `src/app/payment-processing/domain/state/` | Enforces only legal Section 2.5 transitions (`nextStatus`); forbids every illegal transition by default; blocks auto-refunding `Unknown` | `docs/patterns/state.md` |
| **Chain of Responsibility** | Member 2 (Hana) | `src/app/fraud-checks/domain/rule/` | Ordered fraud rules (blocked account → single min/max → daily limit → velocity); first failing rule returns its exact reason; runtime-rebuildable via FR-24 | `docs/patterns/chain-of-responsibility.md` |
| **Adapter + Factory** | Member 3 (Abdelsalam) | `src/app/biller-integration/adapter/` & `factory/` | Hides REST JSON, SOAP XML, and async callback protocols behind `BillerAdapter`; config-driven lookup without `switch` | `docs/patterns/adapter-factory.md` |
| **Command** | Member 3 (Abdelsalam) | `src/app/biller-integration/command/` | Encapsulates scheduled `Unknown` status re-queries (`1, 5, 15 min`) as `RetryUnknownPaymentCommand` objects testable with `FakeClock` | `docs/patterns/command.md` |
| **Observer** | Member 4 (Alaa) | `src/lib/event/`, `src/app/notifications/observer/`, `src/app/reconciliation/service/settlement-uploaded.observer.ts` | Decouples payment and settlement outcomes from notification delivery and reconciliation consumers over `DomainEventBus` | `docs/patterns/observer.md` |

### Summary of Before-State & Key AI Refactoring Critiques
1. **Strategy (`d8dbb06` → `f161d6d`):** Replaced a monolithic `if/else` fee method with `FixedFeeStrategy`, `PercentageFeeStrategy`, `TieredFeeStrategy`, `PromotionFeeStrategy`, and `FeeStrategyResolver`. *Critique:* Rejected injecting `FeeConfigurationRepository` into pure domain strategy classes (violated `domain -> lib/utils only`) and replaced JS `Number` percentage math with `Money.multiplyRateHalfUp`.
2. **State (`9064c0b` → `87f893f`):** Replaced nested `if/else` `nextStatus` with an abstract `PaymentState` (forbidding all events by default) and 8 concrete state classes. *Critique:* Rejected a plain `Map` transition table; fixed `PaymentTransitions` mutating in-memory status before DB save succeeded, added optimistic `WHERE id = ? AND status = fromStatus` (`ConcurrentStatusChangeError`), added DB `CHECK` constraint, and made status + status-log save atomic.
3. **Chain of Responsibility (`8c27a8b` → `f9e8ff6`):** Replaced `FraudCheckService.reasonFor` with `BaseFraudRule`, 4 rule classes, and `buildFraudChain`. *Critique:* Rejected reading `account.dailyLimit` from the caller (now derived from `verificationLevel` and config), removed `lib/config` import from `domain/`, fixed Africa/Cairo DST day-boundary calculation in `activity-window.ts`, and excluded `ACCOUNT_BLOCKED`/`VELOCITY_BLOCKED` rejections from velocity counts.
4. **Adapter + Factory (`f6de676` → `23fdb28`):** Replaced procedural `BillerClientService` with `ElectroCoAdapter` (v1/v2), `AquaCoAdapter`, `TopUpNetAdapter`, and `BillerAdapterFactory`. *Critique:* Rejected hardcoded `switch (billerCode)` factory in favor of injected registry (`BILLER_ADAPTER_REGISTRY`), added XML escaping and plain-language SOAP fault translation, and configured circuit breakers to ignore 4xx business refusals.
5. **Command (`f4a689a` → `0ad7a1e`):** Replaced procedural retry helper with `RetryUnknownPaymentCommand` + `RetrySchedulerService` (wired to `DI_TOKENS.UNKNOWN_PAYMENT_SCHEDULER` with an unref'd background poll timer). *Critique:* Rejected AI's proposal to auto-fail/refund `Unknown` payments after 3 unresolved retries; payments now stop at `AWAITING_RECONCILIATION` and wait for reconciliation or late callback.
6. **Observer (`docs/patterns/observer.md`):** Replaced a `switch` dispatcher inside `NotificationService` with per-event observer classes subscribing to `DomainEventBus`. *Critique:* Rejected re-exporting `NotificationService` from `NotificationsModule` (preserved decoupling), rejected copying customer PII (`phone`) into broker events (kept `AccountContactPort`), and fixed an async test assertion that could never fail.

---

## 6. Testing, Coverage, TDD Evidence & 8 Hard Cases

### Automated Test & Coverage Summary (Verified via `npm run lint`, `npm run build`, `npm run test:cov`)
- **Lint (`oxlint --type-aware src/`):** **0 warnings, 0 errors** across **210 files** (111 rules).
- **Test Suites:** **58 passed / 58 total** (**336 tests passed**, 0 failed).
- **Domain & Service Coverage (CI gate ≥ 70% lines):**
  - **Lines:** **96.92%** (`1136 / 1172`) · **Statements:** **96.93%** (`1200 / 1238`) · **Functions:** **99.09%** (`219 / 221`) · **Branches:** **80.81%** (`632 / 782`)

| Module (`domain` + `service` + `lib/utils`) | Lines Covered | Line % |
|---|---:|---:|
| `accounts-wallet` | 230 / 236 | **97.46%** |
| `audit` | 17 / 17 | **100.00%** |
| `biller-catalog` | 117 / 132 | **88.64%** |
| `biller-integration` | 96 / 96 | **100.00%** |
| `fees-commissions` | 133 / 140 | **95.00%** |
| `fraud-checks` | 99 / 99 | **100.00%** |
| `notifications` | 38 / 38 | **100.00%** |
| `payment-processing` | 277 / 279 | **99.28%** |
| `reconciliation` | 83 / 86 | **96.51%** |
| `lib/utils` (`money.ts`) | 46 / 49 | **93.88%** |

- **OpenAPI / Swagger Coverage:** **29 documented REST endpoints** verified via Swagger tests (`test/integration/member1-swagger.spec.ts` — 17 endpoints including FR-6 `POST/PATCH /admin/billers/:id/services`; `payments-api.spec.ts` — 7 payment & support endpoints; `final-wiring-swagger.spec.ts` — 2 FR-24 `/admin/config/limits` endpoints + DI singleton wiring; `topupnet-callback-swagger.spec.ts` — `POST /callbacks/topupnet`; plus `GET /notifications/payment/:reference` and `GET /health`).
- **Note on integration tests:** `npm test` runs in CI without requiring external Docker containers (`EVENT_BUS_DRIVER=memory` and mocked TypeORM repositories, with real HTTP servers for mock billers and real NestJS/Swagger bootstrapping).

### TDD Commit Evidence (Preserved via Merge Commits — Never Squashed)

| # | Feature | Owner | Red (Failing Test First) | Green (Initial Implementation) | Refactor (Cleanup / Pattern) |
|---:|---|---|---|---|---|
| 1 | **Fee Calculation & Agent Commission** | Member 1 | `a666c62` `test(fees): add failing tests...` | `d8dbb06` `feat(fees): implement initial if-else...` | `f161d6d` `refactor(fees): apply Strategy pattern...` |
| 2 | **Payment State Machine** | Member 2 | `70a8f84` `test: failing test for the payment state machine` | `9064c0b` `feat: add payment state machine with conditional logic` | `87f893f` `refactor: apply the State pattern...` |
| 3 | **Payment Idempotency** | Member 2 | `cd9813e` `test: failing test for payment idempotency` | `693edff` `feat: add idempotency service for bill payments` | `6b5efa8` `refactor: move request hashing into the domain` |
| 4 | **Fraud Checks Chain** | Member 2 | `36c24cd` `test: failing tests for fraud checks` | `8c27a8b` `feat: add fraud checks before holding money` | `f9e8ff6` `refactor: apply Chain of Responsibility...` |

### Hard-Case Traceability Table (Brief Section 2.7)

| # | Hard Case | Owner | Automated Test File | Status |
|---:|---|---|---|---|
| 1 | Duplicate payment with same idempotency key → 1 charge, first result returned | Member 2 | `test/hard-cases/hard-case-1-double-charge.spec.ts` | **Passing** |
| 2 | ElectroCo takes 12 s (> 10 s timeout → `Unknown`, held, retried 1/5/15 m) | Member 3 | `test/hard-cases/hard-case-2-electroco-timeout.spec.ts` | **Passing** |
| 3 | AquaCo refuses with error code → `Failed`, hold released, SMS reason | Member 3 | `test/hard-cases/hard-case-3-aquaco-refusal.spec.ts` | **Passing** |
| 4 | Two concurrent payments on 1 wallet covering only 1 → 0 negative balance | Member 1 | `test/hard-cases/hard-case-4-concurrent-payments.spec.ts` | **Passing** |
| 5 | SMS provider down on completion → completes, retried 3×, `UNDELIVERED` | Member 4 | `test/hard-cases/hard-case-5-sms-provider-down.spec.ts` | **Passing** |
| 6 | TopUpNet sends duplicate `"success"` callback → completes once, logged | Member 3 | `test/hard-cases/hard-case-6-topupnet-duplicate-callback.spec.ts` | **Passing** |
| 7 | Settlement file lists a PayLink `Failed` payment → flagged, not auto-changed | Member 1 | `test/hard-cases/hard-case-7-reconciliation-mismatch.spec.ts` | **Passing** |
| 8 | New biller added without changing existing modules | Member 3 | `test/hard-cases/hard-case-8-add-new-biller.spec.ts` | **Passing** |
| NFR-5 | 100% of ledger movements audited in same DB transaction (0 unaudited) | Member 1 | `test/hard-cases/audit-consistency.spec.ts` | **Passing** |
| Extra | Duplicate/competing biller results (callback/retry/settlement) | Member 2 | `test/hard-cases/duplicate-biller-result.spec.ts` | **Passing** |

---

## 7. Change Request: ElectroCo API v2 Isolation Proof

*(Full proof: `docs/report/electroco-v2-proof.md`, delivered in dedicated PR #17 on branch `feat/electroco-v2`, commit `67a6a4b`)*

ElectroCo API v2 introduced three breaking changes: (1) renamed routes/fields (`/v2/accounts/:meterId/invoice`, `/v2/settlements`), (2) integer piaster amounts converted with BigInt-backed `Money.toPiasters()` / `Money.fromPiasters()` (zero floating point), and (3) `HMAC-SHA256` request signing (`X-ElectroCo-Timestamp` and `X-ElectroCo-Signature` over `METHOD\nPATH\nTIMESTAMP\nRAW_BODY`).

**Exact changed production files (`git diff --name-only src/`):**
```text
src/app/biller-integration/adapter/electroco/electroco.adapter.ts
src/app/biller-integration/adapter/electroco/v2/electroco-v2.adapter.ts
src/app/biller-integration/adapter/electroco/v2/electroco-v2.adapter.spec.ts
```
- **0 files changed** in `accounts-wallet`, `biller-catalog`, `fees-commissions`, `audit`, `reconciliation`, `payment-processing`, `fraud-checks`, `notifications`, `biller-integration/factory`, `biller-integration.module.ts`, `src/lib/`, or `src/pkg/`.
- **Matching mock & integration test (named separately):** `mock-billers/electroco/server.js` (`/v2/*` routes with `crypto.timingSafeEqual` verification, v1 kept compatible) and `test/integration/electroco-v2.spec.ts` (signed flow, `35000` piasters payload, `401 INVALID_SIGNATURE` rejection). Config keys `ELECTROCO_API_VERSION=v2` and `ELECTROCO_SIGNING_SECRET` already existed.

---

## 8. CI/CD Pipeline, Local Deployment, Load Test & Cloud Comparison

### CI/CD Pipeline (`.github/workflows/ci.yml`) & Two-Command Run
- **Every push & PR (`build-lint-test` + `images` on `ubuntu-latest`):** `npm ci`, `oxlint --type-aware src/`, `nest build`, `jest --coverage` (**fails below 70% lines**), uploads coverage artifact, and runs `docker compose build` for `app` + all 3 mock billers.
- **Push to `main` (`deploy` on self-hosted runner `[self-hosted, linux, paylink]`):** `scripts/deploy.sh` tags the running image as `previous`, builds, runs `docker compose up --wait` (6 healthy containers: PostgreSQL, RabbitMQ, App, ElectroCo, AquaCo, TopUpNet), verifies `GET /health`, and **automatically rolls back** to `previous` if any step fails. Manual rollback: `scripts/rollback.sh [version]` (documented in `docs/deployment/rollback.md`; verified live on 16 Dec against an intentional failing build).
- **Two-command clean start (`README.md`):** `cp .env.example .env && docker compose up --build` (optionally followed by `./scripts/seed-billers.sh` or `node scripts/paylink-cli.mjs demo`).

### Load Test (NFR-2: 100 payments/sec × 60 s)
- **Script:** `test/load/payments.k6.js` (run via `scripts/load-test.sh` or manual GitHub Actions workflow `.github/workflows/load-test.yml`). Seeds `electroco`, creates/tops up **1,200 wallets** in batched HTTP calls (`ceil(6000 / 5)`), selects wallets round-robin to stay within the real `5/60 s` velocity rule and `5,000 EGP` basic daily limit, passes `x-account-id` and `Idempotency-Key`, and verifies `http_req_failed < 1%`, `p(95) < 1000 ms`, and `> 99%` `status === 'COMPLETED'`.
- **Measured result: passed.**

| Metric | Target | First full run (PR #27) | Final run (PR #29) |
|---|---|---:|---:|
| Payments sent | 6,000 | 444 | **6,000** |
| Payments completed | > 99% | 44 (9.9%) | **6,000 (100%)** |
| HTTP error rate | < 1% | 14.1% | **0%** |
| p95 / p99, all requests | p95 < 1,000 ms | 60,000 / 60,001 ms (client timeout) | **322 / 511 ms** |
| p95 / p99, payments only | | 60,002 / 60,002 ms | **389 / 524 ms** |
| All thresholds passed | yes | no | **yes** |

The final run is [workflow run 50356423011](https://github.com/AlaaOkasha360/paylink-backend/actions/runs/50356423011) (18 Dec 2026), against the deployed stack (commit `9693da1`, PostgreSQL and RabbitMQ) on the team laptop. k6 reports 94.5 payments/s because it divides by the whole 63.5 s run, including the creation of the wallets. In the 60 s window it sent all 6,000 payments (100/s) and dropped none. Afterwards all 6,000 payments were `COMPLETED`, no wallet balance was negative, and 6,000 SMS and 6,000 push messages were `SENT`. All payments went to ElectroCo, so AquaCo (2-4 s per call) was not measured at this rate.

**What the first run found:** `WalletService` opened its own transaction, on a second pool connection, inside the payment's transaction. With 10 payments in flight all 10 connections were held and each payment waited for an eleventh: a connection-pool deadlock, seen in `pg_stat_activity` as 10 sessions `idle in transaction`. The hold was also committed separately, so a payment rollback could have left money held. The unit tests missed it because they mock the transaction. PR #28 makes `WalletService` join the caller's transaction through `TransactionRunner`, with a regression test.

### One-Page Deployment Comparison (`docs/deployment/deployment-comparison.md`)

| Dimension | 1. Local: Docker Compose (Current) | 2. Single Cloud VM + Compose (e.g. AWS EC2) | 3. Managed Containers (ECS Fargate + RDS + Amazon MQ) |
|---|---|---|---|
| **How we deploy** | Push to `main` → self-hosted runner → `scripts/deploy.sh` (health check + auto-rollback) | Same script over SSH or a runner on the VM | Push image to registry, update ECS service (rolling / blue-green) |
| **Est. Monthly Cost** | $0 extra (laptop already owned) | ≈ $30–45 (`t3.medium` 2 vCPU / 4 GB + disk, IP, backups) | ≈ $90–130 (Fargate 1 vCPU/2 GB ≈ $36 + RDS `db.t4g.micro` ≈ $12 + storage + Amazon MQ `mq.t3.micro` ≈ $25 + ALB ≈ $20) |
| **Scaling** | None beyond laptop CPU/RAM | Vertical only (bigger VM, requires restart) | Horizontal: add app tasks behind ALB; resize managed DB/broker independently |
| **Availability** | Down when laptop sleeps/offline; no backups | Single VM in one zone; survives laptop issues only | Tasks auto-restart; RDS & Amazon MQ support Multi-AZ (≈ 2× cost) |
| **Main Risks** | Single point of failure; demo credentials (`change_me`); not publicly reachable | Team owns OS patching, Docker, DB/broker upgrades, backups, and TLS | Higher cost; IAM/VPC/security-group setup; cloud vendor lock-in |
| **Operations Effort** | Lowest | Medium (all components on one box) | Lowest day-to-day; highest initial setup |
| **Fit for PayLink** | Course demo and development | Small pilot with few users | Production with real money and customers |

**Recommendation:** Keep **local Docker Compose** for the course (zero cost, automated deploy and rollback already working, matches the brief). For production, choose **Option 3 (Managed Containers)**: financial wallets require managed backups, Multi-AZ PostgreSQL, and horizontal scaling; the exact same Docker image moves there unchanged by updating `DB_HOST` and `BROKER_URL`. *(Pricing checked 16 Dec 2026, US East on-demand, ~730 h/month, excluding taxes/free tier; Frankfurt/Bahrain regions closer to Egypt are typically 10–20% higher.)*

---

## 9. Lessons About AI (Numbers from `docs/prompt-log.md`)

| Metric | Phase 1 | Phase 2 | Combined Total |
|---|---:|---:|---:|
| **Logged structured prompts** | 11 | **17** | **28** |
| **Accepted as-is / minor edits** | 2 | **0** | **2** |
| **Fixed after review/testing** | 8 | **10** | **18** |
| **Rejected / Rejected & fixed** | 1 | **7** | **8** |

### Concrete Lessons Learned
1. **Where AI helped most:** Rapid scaffolding of NestJS modules, Swagger DTOs, TypeORM entities, Jest test matrices, mock billers, and Mermaid diagrams once strict port interfaces (`interface/*.port.ts`), `Money` helpers, and explicit constraints were supplied upfront.
2. **Where AI failed (caught by review, compilers, and tests):**
   - **Financial invariants:** Proposed floating-point money (`Number(...) * 100` in ElectroCo v2), auto-refunding `Unknown` payments after 3 retries (violating §2.5), a fictitious `Cancelled` state, a single-balance wallet instead of `available`/`held` derived from the ledger, and reading `dailyLimit` from the caller instead of config.
   - **Architecture & DI wiring:** Re-exported `NotificationService` (breaking Observer decoupling), injected TypeORM repositories into pure Strategy classes, imported `lib/config` inside `domain/`, copied customer PII (`phone`) into broker events instead of using `AccountContactPort`, and required `useExisting` (not `useClass`) on `DI_TOKENS.FRAUD_CHECK_PORT` so runtime FR-24 limit updates share a single `FraudCheckService` instance.
   - **Integration & load-test realism:** `oxlint --type-aware`, `tsc`, Jest, and end-to-end review caught `TS1272` decorator interface imports, async assertions that could never fail, DST day-boundary bugs, schema column drift between Phase 1's ER diagram and entities, `DI_TOKENS.UNKNOWN_PAYMENT_SCHEDULER` missing its export alias, and a 200-wallet k6 profile that would violate the real `5/60 s` velocity rule on ~83% of requests.
   - **Concurrency that mocks hide:** the AI-generated `WalletService` opened a second transaction inside the payment's transaction. All 329 tests passed because they mock the transaction; the first full load test froze the application (Section 8).
3. **Key takeaway:** Structured prompts (Role, Context, Constraints, Output) cut boilerplate dramatically, **yet all 17 logged Phase 2 AI answers needed fixes or rejection** — AI accelerates typing, while engineering judgement, automated tests and a realistic load test are what establish correctness.

---

## 10. Demo Video Plan (`docs/report/demo-script.md`)

- **Duration:** Maximum 8 minutes (led by Member 3, Abdelsalam):
  1. **0:00–0:45 — Startup & Seeding:** Run `cp .env.example .env && docker compose up --build`, verify `GET /health` (PostgreSQL + RabbitMQ + 3 mock billers), run `./scripts/seed-billers.sh`, and show Swagger UI (29 endpoints) / `paylink-cli.mjs`.
  2. **0:45–3:00 — Act 1 (Pay a Bill):** Register/verify Sara, top up `500.00 EGP`, inquire ElectroCo meter `123456` (`350.00 + 2.50 = 352.50`), pay with `Idempotency-Key` (`COMPLETED`), replay the same key (Hard Case 1 — zero extra charge), show ledger, support history, and notification.
  3. **3:00–5:15 — Act 2 (Failed Payment Refunded + Timeout):** Trigger AquaCo `failNextPay: true` → `Failed → Refunded`, hold released back to `availableBalance`, SMS and push with the reason logged; briefly demonstrate ElectroCo `payDelayMs: 12000` → `UNKNOWN` with funds still held (never auto-refunded).
  4. **5:15–6:30 — Act 3 (ElectroCo v2 Proof):** Switch `ELECTROCO_API_VERSION=v2`, verify `/v2/settlements`, integer piasters (`12550`), HMAC signature, and `git diff --name-only` from PR #17.
  5. **6:30–8:00 — Act 4 (CI/CD & Deploy):** Show GitHub Actions run (`build-lint-test` with 96.92% coverage, `images`, `deploy` + `/health`), `Load test` result, rollback command (`scripts/rollback.sh`), and key AI lessons.
