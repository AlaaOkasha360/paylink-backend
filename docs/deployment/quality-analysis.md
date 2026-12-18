# Quality analysis: performance, availability, modifiability

Architecture: NestJS modular monolith ([ADR 0001](../adr/0001-architecture-style.md)), PostgreSQL 16, RabbitMQ for domain events ([ADR 0002](../adr/0002-module-communication.md)), three mock billers, deployed with docker compose on one laptop.

## Performance (NFR-2: 100 payments per second for 60 seconds)

**Where time and contention go in one payment:**

| Step | Cost | Design response |
|---|---|---|
| Biller call | ElectroCo < 1 s, **AquaCo 2–4 s**, TopUpNet async | Non-blocking HTTP and a separate concurrency limit per biller. At 100/s, AquaCo alone needs 200–400 requests in flight. |
| Wallet hold / charge | Row lock on one wallet per payment | Locks are per wallet, so different customers don't wait for each other. The load test spreads payments round-robin across 1,200 wallets (`ceil(6000 / 5)`) so each wallet stays within the real 5-payments/60 s velocity limit and 5,000 EGP basic daily limit. |
| Database | Several writes per payment (payment, status log, ledger, audit) | Short transactions; ledger + audit in the same transaction. |
| Notifications | SMS and push, each with up to 3 attempts | Off the request path: payment publishes an event and returns. |

**Measurement:** `test/load/payments.k6.js` (k6, constant arrival rate 100/s for 60 s, thresholds: < 1% HTTP errors, p95 < 1 s, > 99% completed payments), run by the manual "Load test" workflow against the deployed stack.

**Result: passed.**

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

**Likely bottlenecks:** the PostgreSQL connection pool (default 10 in TypeORM; one connection per payment since PR #28, so extra payments queue instead of deadlocking), and AquaCo's latency if the payments go to AquaCo. One app process on one laptop is the hard ceiling (see Availability).

## Availability

| Failure | Effect | What we built |
|---|---|---|
| One biller down or slow | Only that biller's payments fail or become `Unknown` | 10 s timeout, a circuit breaker and a concurrency limit **per biller**. Unknown payments are re-queried after 1, 5 and 15 min and never refunded automatically (NFR-3, hard case 2). |
| SMS provider down | Payment still completes; push still arrives | 3 attempts, then `UNDELIVERED` (hard case 5). Each channel has its own attempts. |
| RabbitMQ down | Payments continue; events published during the outage are lost (logged) | `publish()` has a timeout and never throws; `/health` returns 503; automatic reconnect. Outbox is future work. |
| PostgreSQL down | No payments (by design: no money without the ledger) | `/health` returns 503. |
| App crash / bad release | Downtime until restart or rollback | `restart: unless-stopped`; the deploy health check rolls back to the previous image automatically. |
| Laptop off | Everything down | Single point of failure; accepted for a local deployment ([deployment comparison](deployment-comparison.md)). |

## Modifiability (NFR-4)

- **ElectroCo API v2** (new field names, piasters, HMAC signing) changed only `src/app/biller-integration/adapter/electroco/`, plus the mock and the signing-secret configuration. Proof: `git diff --name-only` in `docs/report/electroco-v2-proof.md`.
- **A new biller** = a new adapter folder + registration in the factory + configuration (Adapter + Factory, `hard-case-8-add-new-biller` test).
- **A new notification channel or reaction** = a new provider in `src/pkg/` or a new observer subscribing to an existing event. The payment code is unchanged (Observer).
- **A new fee rule** = a new strategy class (Strategy, Member 1).

**The cost of this flexibility:** more files (ports, tokens, adapters) and more indirection than a straight-line implementation. The boundaries are kept by code review, not by the compiler.
