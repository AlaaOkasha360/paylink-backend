# PayLink Backend — Phase 2 Final System Report

- **Project:** PayLink Bill-Payment & Digital Wallet Backend (Year Work Project — Phase 2 Final)
- **Repository:** `https://github.com/AlaaOkasha360/paylink-backend` · **Tag:** `final`
- **Stack (fixed from Phase 1):** NestJS 12 (TypeScript, Node 24), PostgreSQL 16, TypeORM, RabbitMQ, Jest, oxlint, Docker Compose, GitHub Actions
- **Submission Date:** Friday, 18 December 2026

---

## 1. Team & Rotated Phase 2 Lead Roles

Per Brief Section 7, leadership roles rotated between Phase 1 and Phase 2:

| Member | Phase 1 Lead Role | Phase 2 Lead Role (Rotated) | Modules Owned (`src/app/`) |
|---|---|---|---|
| **Member 1 — Sayed Mamdouh** | Requirements Lead | **Quality & DevOps Lead** | `accounts-wallet`, `biller-catalog`, `fees-commissions`, `audit`, `reconciliation`, initial 12-table migration, final report assembly |
| **Member 2 — Hana Ahmed** | Requirements & NFRs | **Payment Engine Lead** | `payment-processing`, `fraud-checks`, support APIs, `PaymentResultPort` |
| **Member 3 — Mohammed Abdelsalam** | Architecture Lead | **Requirements & Product Lead** | `biller-integration`, 3 mock billers, ElectroCo v2 change request, traceability, 8-min demo |
| **Member 4 — Alaa Okasha** | DevOps Lead | **Architecture Lead** | `notifications`, `health`, `src/pkg/` providers & RabbitMQ broker, Docker/CI/CD, ADRs, load test, deployment docs |

---

## 2. Architecture Overview, ADRs & Event-Driven Evolution

PayLink is built as a **modular monolith with explicit port boundaries** (NestJS 12, PostgreSQL 16) and evolved so **Notifications** and **Reconciliation** run asynchronously over **RabbitMQ** inside `docker-compose.yml`.

```mermaid
flowchart LR
  client([Customer / Agent / Admin / Support]) -->|REST + OpenAPI /docs| API
  subgraph API[PayLink NestJS Modular Monolith]
    PP[payment-processing] -->|WalletPort| AW[accounts-wallet]
    PP -->|FeeCalculatorPort| FC[fees-commissions]
    PP -->|FraudCheckPort| FR[fraud-checks]
    PP -->|BillerAdapter| BI[biller-integration]
    BI -->|PaymentResultPort| PP
    RE[reconciliation] -->|PaymentResultPort| PP
    AW & BC[biller-catalog] & FC & RE -->|AuditPort| AU[audit]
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
| **ADR 0001** (`0001-architecture-style.md`) | **Modular monolith with ports** (`src/app/<feature>/`, `interface/*.port.ts`, DI tokens in `src/lib/di/tokens.ts`) | Microservices; classic layered app without module boundaries | Keeps wallet hold + ledger + audit in one atomic PostgreSQL transaction and isolates biller changes, while accepting a single deployable process/failure domain. |
| **ADR 0002** (`0002-module-communication.md`) | **Synchronous ports** for commands/queries + **Domain Events over RabbitMQ** (`EVENT_BUS_DRIVER=memory\|rabbitmq`) | Synchronous-only calls; event-driven everywhere | Decouples payments from SMS outages (Hard Case 5) and gives Notifications & Reconciliation durable queues (`paylink.<consumer>.<Event>`). Accepted risk: no outbox yet if broker is down at publish time (logged, never fails payment). |
| **ADR 0003** (`0003-data-ownership.md`) | **Single PostgreSQL DB with strict per-module table ownership** (12 tables in `src/lib/db/migrations/1734400000000-InitialPayLinkSchema.ts`) | Shared unrestricted schema; database-per-module | Prevents bypassing ledger/audit invariants and keeps personal data (`phone`, `locale`) in `accounts` via `AccountContactPort`, enforced by CODEOWNERS and PR reviews. |

### Event-Driven Evolution (Notifications & Reconciliation)
- **Notifications** subscribes via `PaymentCompletedObserver`, `PaymentFailedObserver`, and `PaymentUnknownObserver` using consumer name `'notifications'` → durable RabbitMQ queues `paylink.notifications.Payment{Completed,Failed,Unknown}`.
- **Reconciliation** publishes `SettlementUploaded` on CSV upload and subscribes via `SettlementUploadedObserver` using consumer name `'reconciliation'` → durable queue `paylink.reconciliation.SettlementUploaded`.
- Both switch seamlessly between `InMemoryDomainEventBus` (Jest/CI) and `RabbitMqDomainEventBus` (Docker Compose) with zero business-logic edits.

### Quality Analysis Summary (`docs/deployment/quality-analysis.md`)
- **Performance:** Non-blocking biller HTTP client with per-biller concurrency pools and 200-wallet k6 profile (`test/load/payments.k6.js`) to avoid single-row lock contention on `wallets`.
- **Availability / Resilience:** Per-biller 10 s timeout, circuit breaker, and bulkhead isolation (an AquaCo outage yields 0 failures on ElectroCo, NFR-3); SMS failures never fail payments (Hard Case 5).
- **Modifiability:** All protocol DTOs, XML builders, and HMAC signatures live strictly inside `src/app/biller-integration/adapter/<biller>/` (proven by ElectroCo v2 diff and Hard Case 8).

---

## 3. Design Pattern Catalogue & Folder Mapping

Full notes (problem, code before, structured AI refactoring prompt & answer, engineering critique, final code) live in `docs/patterns/`:

| Pattern | Owner | Repository Folder(s) | Real Problem Solved | Note File |
|---|---|---|---|---|
| **Strategy** | Member 1 (Sayed) | `src/app/fees-commissions/domain/strategy/` | Fixed (`2.50`), percentage (`1.5%`, min `1.00`), tiered (`2.00`/`4.00` at `200.00`), and promotion (`0.00`) fees without `if/else` chains; pure `Money` math | `docs/patterns/strategy.md` |
| **State** | Member 2 (Hana) | `src/app/payment-processing/domain/state/` | Enforces only legal Section 2.5 transitions; prevents auto-refunding `Unknown` | `[PENDING MEMBER 2 MERGE: docs/patterns/state.md]` |
| **Chain of Responsibility** | Member 2 (Hana) | `src/app/fraud-checks/domain/rule/` | Ordered fraud rules (blocked, single min/max, daily limit, velocity) | `[PENDING MEMBER 2 MERGE: docs/patterns/chain-of-responsibility.md]` |
| **Adapter + Factory** | Member 3 (Abdelsalam) | `src/app/biller-integration/adapter/` & `factory/` | Hides REST JSON, SOAP XML, and async callbacks behind `BillerAdapter`; config-driven selection | `docs/patterns/adapter-factory.md` |
| **Command** | Member 3 (Abdelsalam) | `src/app/biller-integration/command/` | Encapsulates scheduled `Unknown` status re-queries (`1, 5, 15 min`) testable with `FakeClock` | `docs/patterns/command.md` |
| **Observer** | Member 4 (Alaa) | `src/lib/event/`, `src/app/notifications/observer/`, `src/app/reconciliation/service/settlement-uploaded.observer.ts` | Decouples payment & settlement outcomes from notification delivery and reconciliation consumers | `docs/patterns/observer.md` |

---

## 4. Testing, Coverage, TDD Evidence & 8 Hard Cases

### Automated Test & Coverage Summary (Verified via `npm run test:cov`)
- **Lint:** `oxlint --type-aware src/` — **0 warnings, 0 errors** across 151 files.
- **Test Suites:** **37 passed / 37 total** (**119 tests passed**, 0 failed).
- **Domain & Service Line Coverage (CI gate ≥ 70%):** **95.38% lines** (Statements 95.42%, Branches 77.40%, Functions 98.37%):
  - `accounts-wallet/domain/ledger`: **100%** · `accounts-wallet/service`: **96.27%**
  - `audit/service`: **100%** · `biller-catalog/service`: **82.43%**
  - `fees-commissions/domain/strategy`: **95.94%** · `fees-commissions/service`: **93.93%**
  - `reconciliation/service`: **96.25%** · `biller-integration/service`: **100%**
  - `notifications/service`: **100%** · `lib/utils/money.ts`: **93.87%**
- **OpenAPI / Swagger Coverage:** `test/integration/member1-swagger.spec.ts` verifies all **15 Member 1 endpoints** + `POST /callbacks/topupnet` + `GET /notifications/payment/:reference` + `GET /health` (**18 endpoints merged**, reaching **25 endpoints** once Member 2 merges the 7 payment/support endpoints).

### TDD Commit Evidence (Merge Commits — No Squash)
1. **Feature 1 — Fee Calculation & Agent Commission (Member 1):**
   - `a666c62` `test(fees): add failing tests for fee calculation and commission rules` *(Red — 5/5 failed)*
   - `d8dbb06` `feat(fees): implement initial if-else fee calculator` *(Green — 5/5 passed, "Code Before")*
   - `f161d6d` `refactor(fees): apply Strategy pattern to fee calculation` *(Refactor — 7/7 passed)*
2. **Feature 2 — Payment State Machine (Member 2):** `[PENDING MEMBER 2 MERGE: Red -> Green -> Refactor commit SHAs]`
3. **Feature 3 — Payment Idempotency (Member 2):** `[PENDING MEMBER 2 MERGE: Red -> Green -> Refactor commit SHAs]`

### Hard-Case Traceability Table (Section 2.7)

| # | Hard Case | Owner | Automated Test File | Status |
|---:|---|---|---|---|
| 1 | Duplicate payment with same idempotency key | Member 2 | `[PENDING MEMBER 2 MERGE: test/hard-cases/hard-case-1-*.spec.ts]` | Pending M2 PR |
| 2 | ElectroCo takes 12 s (> 10 s timeout → `Unknown`, held, retried 1/5/15 m) | Member 3 | `test/hard-cases/hard-case-2-electroco-timeout.spec.ts` | **Passing** |
| 3 | AquaCo refuses with error code → `Failed`, hold released, SMS reason | Member 3 | `test/hard-cases/hard-case-3-aquaco-refusal.spec.ts` | **Passing** |
| 4 | Two concurrent payments on 1 wallet covering only 1 → 0 negative balance | Member 1 | `test/hard-cases/hard-case-4-concurrent-payments.spec.ts` | **Passing** |
| 5 | SMS provider down on completion → completes, retried 3×, `UNDELIVERED` | Member 4 | `test/hard-cases/hard-case-5-sms-provider-down.spec.ts` | **Passing** |
| 6 | TopUpNet sends duplicate `"success"` callback → completes once, logged | Member 3 | `test/hard-cases/hard-case-6-topupnet-duplicate-callback.spec.ts` | **Passing** |
| 7 | Settlement file lists a PayLink `Failed` payment → flagged, not auto-changed | Member 1 | `test/hard-cases/hard-case-7-reconciliation-mismatch.spec.ts` | **Passing** |
| 8 | New biller added without changing existing modules | Member 3 | `test/hard-cases/hard-case-8-add-new-biller.spec.ts` | **Passing** |
| NFR-5 | 100% of ledger movements audited in same DB transaction (0 unaudited) | Member 1 | `test/hard-cases/audit-consistency.spec.ts` | **Passing** |

---

## 5. Change Request: ElectroCo API v2 Proof (`docs/report/electroco-v2-proof.md`)

Applied on dedicated branch/PR `feat/electroco-v2` (renamed routes/fields, exact integer piasters via `billAmount.toPiasters()`, HMAC-SHA256 headers `X-ElectroCo-Timestamp` and `X-ElectroCo-Signature`).

**Exact changed production files (`git diff --name-only src/`):**
```text
src/app/biller-integration/adapter/electroco/electroco.adapter.ts
src/app/biller-integration/adapter/electroco/v2/electroco-v2.adapter.ts
src/app/biller-integration/adapter/electroco/v2/electroco-v2.adapter.spec.ts
```
- **0 files changed** in `accounts-wallet`, `biller-catalog`, `fees-commissions`, `audit`, `reconciliation`, `payment-processing`, `fraud-checks`, `notifications`, `biller-integration/factory`, `src/lib/`, or `src/pkg/`.
- Matching test/mock updates (named separately): `mock-billers/electroco/server.js`, `test/integration/electroco-v2.spec.ts` (`ELECTROCO_API_VERSION=v2` and `ELECTROCO_SIGNING_SECRET` already existed in config).

---

## 6. CI/CD Pipeline, Local Deployment, Load Test & Cloud Comparison

### CI/CD Pipeline (`.github/workflows/ci.yml`)
- **Every push & PR (`build-lint-test` + `images`):** `npm ci`, `oxlint`, `nest build`, `jest --coverage` (**fails below 70% lines**), uploads coverage artifact, builds Docker images for `app` + all 3 mock billers.
- **Push to `main` (`deploy` on self-hosted runner):** `scripts/deploy.sh` tags the running image as `previous`, builds, runs `docker compose up --wait` (all 6 containers healthy: PostgreSQL, RabbitMQ, App, ElectroCo, AquaCo, TopUpNet), verifies `GET /health`, and **automatically rolls back** to `previous` on failure (`scripts/rollback.sh <sha>` for manual rollback; verified live on 16 Dec with an intentional failing build).
- **2-Command Clean Run (`README.md`):** `cp .env.example .env && docker compose up --build`.

### Load Test (NFR-2: 100 payments/sec × 60 s)
- Script: `test/load/payments.k6.js` (200 distinct wallets to avoid single-wallet row lock contention, constant arrival rate).
- Result: `[PENDING MEMBER 2 MERGE: run "Load test" workflow once POST /payments is merged and paste metrics from test/load/results/summary.json; if unmerged, report "not measured"]`.

### One-Page Deployment Comparison Summary (`docs/deployment/deployment-comparison.md`)

| Dimension | Local Docker Compose (Current) | Single Cloud VM + Compose | Managed Containers (ECS Fargate + RDS + Amazon MQ) |
|---|---|---|---|
| **Est. Monthly Cost** | \$0 extra | ~\$30–45 / month | ~\$90–130 / month |
| **Scaling** | None (single laptop) | Vertical only | Horizontal auto-scaling |
| **Operational Risk** | Laptop is SPOF; manual uptime | Self-managed OS patching & backups | Higher cost & IAM/IaC complexity; Multi-AZ HA included |

**Recommendation:** Local Compose fits the course environment; Managed Containers is recommended for production because financial wallets require Multi-AZ PostgreSQL, automated backups, and horizontal scaling using the exact same container image.

---

## 7. Lessons About AI (Numbers from `docs/prompt-log.md`)

| Metric | Phase 1 | Phase 2 | Combined Total |
|---|---:|---:|---:|
| **Logged structured prompts** | 11 | **11** | **22** |
| **Accepted as-is / minor edits** | 2 *(+ 1 Phase 1 TODO)* | **0** | **2** |
| **Fixed after review/testing** | 7 | **5** | **12** |
| **Rejected & fixed (critical bug / bad design)** | 1 | **6** | **7** |

### Concrete Lessons Learned
1. **Where AI helped most:** Rapid scaffolding of NestJS controllers, Swagger DTOs, TypeORM entities, Jest unit-test matrices, and Mermaid diagrams once strict ports (`interface/*.port.ts`) and exact constraints were given upfront.
2. **Where AI failed (and how engineering review caught it):**
   - **Financial invariants:** AI repeatedly proposed floating-point money (`Number(...) * 100` in ElectroCo v2) and auto-refunding `Unknown` payments after 3 retries (violating Section 2.5) — both caught and rejected.
   - **Architecture & coupling:** AI re-exported `NotificationService` (breaking Observer decoupling), tried injecting TypeORM repositories into pure Strategy classes (violating `domain -> lib/utils only`), and suggested copying customer PII (`customerPhone`) into broker events instead of using `AccountContactPort`.
   - **Integration drift:** Running real compilers (`tsc`, `oxlint --type-aware`), Jest, and Docker caught `TS1272` decorator interface imports, async test assertions that never flushed `setImmediate`, and schema column mismatches between Phase 1's ER diagram and Member 4's `NotificationEntity`.
3. **Key takeaway:** Structured prompts (Role, Context, Constraints, Output) cut rework significantly, **but every single Phase 2 AI output (11/11) still required human verification, fixes, or rejection** before merging.

---

## 8. Demo Video Plan (`docs/report/demo-script.md`)

- **Duration:** 8 minutes (led by Member 3, Abdelsalam):
  1. Start stack via 2 commands & verify `/health` (PostgreSQL + RabbitMQ + 3 mock billers).
  2. Live bill inquiry & payment through ElectroCo v2 (signed, piasters) + wallet ledger/audit check.
  3. Forced AquaCo refusal → `Failed` → hold released (`Refunded`) → SMS notification.
  4. Forced ElectroCo 12 s timeout → `Unknown` → nightly settlement upload flagging `STATUS_MISMATCH`.
  5. Push to `main` → GitHub Actions CI + ≥70% coverage gate + local self-hosted deploy & rollback proof.
