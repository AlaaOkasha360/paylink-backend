# Final report: sections by Member 4 (Alaa, architecture lead)

Material for the final report (max 15 pages in total; Member 1 assembles). Sources: [ADRs](../adr/), [quality analysis](../deployment/quality-analysis.md), [deployment comparison](../deployment/deployment-comparison.md), [rollback](../deployment/rollback.md).

---

## Architecture overview

PayLink is a **modular monolith**: one NestJS 12 application with one feature module per business area, one PostgreSQL 16 database, and RabbitMQ for domain events ([ADR 0001](../adr/0001-architecture-style.md)).

```mermaid
flowchart LR
  client([Customer / Agent / Admin]) -->|REST + OpenAPI| PP
  subgraph app[PayLink app: NestJS modular monolith]
    PP[payment-processing] -->|WalletPort| AW[accounts-wallet]
    PP -->|FeeCalculatorPort| FC[fees-commissions]
    PP -->|FraudCheckPort| FR[fraud-checks]
    PP -->|BillerAdapter| BI[biller-integration]
    BI -->|PaymentResultPort| PP
    AW -->|AuditPort| AU[audit]
    NO[notifications] -->|AccountContactPort| AW
    RE[reconciliation]
    BC[biller-catalog]
  end
  PP -- PaymentCompleted / Failed / Unknown --> MQ[(RabbitMQ<br/>paylink.events)]
  RE -- SettlementUploaded --> MQ
  MQ --> NO
  BI <--> EB[ElectroCo / AquaCo / TopUpNet]
  app --- DB[(PostgreSQL)]
```

- **Boundaries:** modules use each other only through ports (`interface/*.port.ts`) injected by DI tokens. An import scan found no access to another module's model, repository or service.
- **Communication** ([ADR 0002](../adr/0002-module-communication.md)): synchronous ports where an answer is needed (hold funds, fee, fraud, biller call). Domain events for reactions (notifications, reconciliation), published through the `DomainEventBus` port. The bus runs in memory in tests and over RabbitMQ in docker compose (durable queue per consumer, e.g. `paylink.notifications.PaymentCompleted`). `publish()` never fails a payment.
- **Data ownership** ([ADR 0003](../adr/0003-data-ownership.md)): every table has one owning module. Balances change only through accounts-wallet, with ledger + audit in one transaction. Personal data (phone) stays in accounts and is read through `AccountContactPort`.
- **Quality trade-offs** ([quality analysis](../deployment/quality-analysis.md)):
  - per-biller timeout, circuit breaker and concurrency limit, so one biller's outage doesn't stop the others
  - notifications off the request path (hard case 5)
  - ElectroCo v2 confined to its adapter folder
  - accepted risks: one process (one failure domain), and events lost if RabbitMQ is down at publish time (outbox is future work)

**Patterns owned by Member 4:** Observer: notifications react to payment events without the payment code knowing about them ([pattern note](../patterns/observer.md)).

---

## Pipeline description

`.github/workflows/ci.yml`, GitHub Actions:

| Trigger | Job | What it does |
|---|---|---|
| Every push and PR | `build-lint-test` (required check on `main`) | `npm ci`, oxlint, build, all unit, integration and hard-case tests with coverage. **Fails below 70% line coverage** on `src/app/**/domain` and `service` code. Uploads the coverage report and writes a coverage table to the run summary. |
| Every push and PR | `images` | Builds every image in `docker-compose.yml`: app and the three mock billers. |
| Push to `main` only | `deploy` (self-hosted runner on the team laptop) | `scripts/deploy.sh`: tags the running image as `previous`, builds, `docker compose up --wait` (all six containers healthy), calls `/health`, then tags the image with the commit. If anything fails, the app is **rolled back automatically** to `previous` and the job fails. |
| Manual | `Load test` workflow | k6 against the deployed stack; the result is stored as an artifact. |

Rules around it:
- `main` is protected: a pull request, one approval and a green `build-lint-test` are required.
- No squash merges, so the TDD commit history is kept.
- CODEOWNERS requests the module owner as reviewer.
- Deploy never runs for pull requests, so unreviewed code does not run on the laptop.

**Rollback test (16 Dec):** a build whose `main.ts` threw on startup was deployed on purpose. The health wait failed, the previous image was restored automatically, and `/health` was `ok` again. Manual rollback to any deployed commit: `scripts/rollback.sh <sha>`.

Final pipeline run (`9693da1`): 96.92% line coverage (1,136 / 1,172), 336 tests in 58 suites, 0 lint warnings.

---

## Deployment comparison (summary)

Full table: [deployment-comparison.md](../deployment/deployment-comparison.md).

| | Local compose (current) | One cloud VM with compose | Managed containers (ECS Fargate + RDS + Amazon MQ) |
|---|---|---|---|
| Cost / month (estimate) | $0 extra | ≈ $30–45 | ≈ $90–130 |
| Scaling | none | vertical | horizontal |
| Main risk | laptop is a single point of failure | we patch and back up everything | cost and AWS complexity |

**Recommendation:** local compose for the course. Managed containers for a real launch, because a payment system needs managed backups, Multi-AZ PostgreSQL and horizontal scaling. The same image moves unchanged.

---

## Load-test result (NFR-2)

Target: 100 payments per second for 60 s against the mock billers, < 1% errors, p95 < 1 s. Script: `test/load/payments.k6.js` (1,200 wallets, constant arrival rate).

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
