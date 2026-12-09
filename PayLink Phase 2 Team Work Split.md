# PayLink Phase 2: Team Work Split (4 Members)

*Final system due **Friday, 18 December 2026** (60 points). Individual discussion starts Saturday, 19 December (10 points). Midterm exams: Saturday, 12 December.*

## 1. Overview

Phase 2 turns the Phase 1 design into a working, tested, deployed system. The brief asks for ten deliverables. To work in parallel, the team is split into four **work streams**. Each member owns specific modules, design patterns, hard cases and report sections, and reviews another member's pull requests.

| Member | Work stream | Modules owned |
| --- | --- | --- |
| Member 1 (Sayed) | Wallet, catalog, fees, architecture documents | Accounts and Wallet, Biller Catalog, Fees and Commissions, audit log |
| Member 2 (Hana) | Payment engine and fraud | Payment Processing, Fraud Checks |
| Member 3 (Abdelsalam) | Billers and reconciliation | Biller Integration, mock billers, Reconciliation, ElectroCo v2 change |
| Member 4 (Alaa) | Platform, notifications, pipeline | Notifications, message broker, Docker, CI/CD, deployment |

> Names are suggestions based on the Phase 1 roles. Swap tasks if needed, but keep every module with exactly one owner and update the table in the final report.

### Lead roles (must rotate from Phase 1)

The brief says roles rotate between phases and the report must name who led what. Phase 1 leads were: requirements (Sayed), architecture (Abdelsalam), DevOps (Alaa). Suggested Phase 2 rotation:

| Lead role | Suggested member | What the lead is responsible for |
| --- | --- | --- |
| Requirements and product lead | Member 3 | Hard-case traceability table, demo script, final report acceptance check |
| Architecture lead | Member 4 | Architecture decision records, event-driven evolution, quality analysis |
| Quality and DevOps lead | Member 1 | Test strategy, TDD evidence, coverage gate, pull-request review quality |
| Payment engine lead | Member 2 | Payment life cycle correctness and integration between modules |

## 2. Deliverables and Points

| Criterion | Points | Main owner |
| --- | --- | --- |
| Working system and documented API, all 8 hard cases pass | 10 | Everyone (see section 3) |
| TDD evidence and coverage above 70% | 10 | Everyone, led by Member 1 |
| Design patterns (5), with AI refactoring critique | 10 | Each member writes notes for own patterns |
| ADRs, quality analysis, event-driven evolution | 10 | Member 4 and Member 1 |
| ElectroCo v2 change absorbed by integration only | 5 | Member 3 |
| Pipeline, local deployment, health check, rollback, deployment comparison | 10 | Member 4 |
| Final report, README, 8-minute demo | 5 | Member 1 (report), Member 3 (demo) |
| Individual discussion (live change and questions) | 10 | Each member alone |

## 3. Hard Cases: Owners

Each of the 8 hard cases from section 2.7 of the brief needs at least one automated test. The owner writes the test, and the test name is listed in the final report.

| # | Hard case | Owner | Support |
| --- | --- | --- | --- |
| 1 | Same payment sent twice (idempotency) | Member 2 | Member 1 |
| 2 | ElectroCo takes 12 seconds, payment becomes Unknown | Member 3 | Member 2 |
| 3 | AquaCo refuses with error code, hold released, SMS sent | Member 3 | Member 4 |
| 4 | Two payments at the same moment, balance covers one | Member 1 | Member 2 |
| 5 | SMS provider down, payment still completes | Member 4 | Member 2 |
| 6 | TopUpNet calls callback twice | Member 3 | Member 2 |
| 7 | Settlement file lists a payment that PayLink has as Failed | Member 3 | Member 1 |
| 8 | New biller added without changing existing modules | Member 3 | Member 4 |

## 4. Member 1: Wallet, Catalog, Fees and Architecture Documents

**Goal:** Money is always correct, and the architecture is documented and justified.

### Modules and code

- **Accounts and Wallet:** customers, agents, verification levels, wallets, ledger entries, holds, top-ups (simulated card and agent cash). The balance is always computed from the ledger, never overwritten.
- **Concurrency safety:** two simultaneous payments on one wallet must never produce a negative balance (optimistic locking or row locks). Owns hard case 4.
- **Biller Catalog:** billers, services, required input fields, minimum and maximum amounts, enable and disable.
- **Fees and Commissions:** fixed, percentage, tiered and promotion fees, plus 40% agent commission. All values come from configuration or the database (FR-24), not code.
- **Audit log:** every money movement and admin action records who, when and why (FR-25).
- **Design pattern:** **Strategy** for fee calculation (one note with problem, code before, AI prompt and answer, critique, final code).

### Documents

- Architecture decision records (draft with Member 4): who owns which data, and how modules communicate.
- Final report assembly (maximum 15 pages) and the pattern-to-folder mapping table.
- Coverage and TDD evidence summary for the report.

### Tasks checklist

- [ ] Migrations for accounts, wallets, ledger entries, billers, services, fee configuration, audit log.
- [ ] Wallet operations: hold funds, release hold, finalize charge, credit (with ledger entries).
- [ ] Concurrency test for hard case 4 and a test for exact decimal arithmetic.
- [ ] Fee strategies with unit tests, including promotion dates and rounding.
- [ ] Endpoints for accounts, wallet, catalog and admin configuration documented in OpenAPI.
- [ ] At least one feature with visible TDD history (failing test, code, cleanup).
- [ ] Strategy pattern note.

## 5. Member 2: Payment Engine and Fraud Checks

**Goal:** The payment life cycle follows section 2.5 exactly, and nothing is charged twice.

### Modules and code

- **Payment Processing:** orchestration of the steps in section 2.2 (limits, inquiry, fee, fraud checks, hold, biller call, confirmation, notification event).
- **Payment life cycle:** only the allowed transitions. Initiated to FundsHeld or Rejected, FundsHeld to SentToBiller, SentToBiller to Completed, Failed or Unknown, Unknown to Completed or Failed, Failed to Refunded. Completed, Rejected and Refunded are final. Unknown is never refunded automatically.
- **Idempotency:** same key returns the first result (hard case 1).
- **Fraud Checks:** daily limit, velocity rule (more than 5 payments in 60 seconds blocks for 10 minutes) and blocked-account check, as a chain of rules (FR-18, FR-19, FR-21).
- **Support endpoints:** search a payment by reference and see its full history (FR-20), block and unblock an account.
- **Design patterns:** **State** (payment life cycle) and **Chain of Responsibility** (fraud checks), each with its own note.

### Tasks checklist

- [ ] Payments table, payment status log table and migration.
- [ ] State machine with a test for every allowed and every forbidden transition.
- [ ] Idempotency test (hard case 1) and a concurrency interaction test with Member 1.
- [ ] Fraud chain with unit tests for each rule and for the order of rules.
- [ ] Pay endpoint and support endpoints documented in OpenAPI.
- [ ] At least one feature with visible TDD history.
- [ ] State and Chain of Responsibility pattern notes.

## 6. Member 3: Billers, Reconciliation and ElectroCo v2

**Goal:** Every biller is hidden behind an adapter, so adding or changing one never touches the rest of the system.

### Modules and code

- **Mock billers** (can be told to fail on purpose): ElectroCo (REST JSON, fast), AquaCo (XML, 2 to 4 seconds, rejects amounts above the bill), TopUpNet (asynchronous with callback). NetCo batch CSV is optional.
- **Biller Integration:** one adapter per biller, a factory that selects the adapter from configuration, a 10-second timeout, retry of Unknown payments after 1, 5 and 15 minutes, and callback handling with duplicate protection (hard cases 2, 3, 6).
- **Reconciliation:** read a settlement file, compare it with PayLink payments, and produce a difference report that flags (but does not auto-change) mismatches (hard case 7, FR-26).
- **ElectroCo API v2 change request:** field names change, amounts move from pounds to piasters, and every request is signed. Only the ElectroCo integration changes. Produce the exact list of changed files and show that other modules are unchanged (for example `git diff --name-only`).
- **Design patterns:** **Adapter and Factory** (billers) and **Command** (retries), each with its own note.

### Tasks checklist

- [ ] Mock servers that follow the contract and can fail, delay or duplicate callbacks.
- [ ] Adapters with a common interface: inquiry, pay, query status.
- [ ] Tests for hard cases 2, 3, 6, 7 and 8.
- [ ] Retry scheduling with a controllable clock in tests.
- [ ] ElectroCo v2 implemented in a separate branch and pull request, with the changed-files proof.
- [ ] Adapter, Factory and Command pattern notes.
- [ ] Demo script (requirements and product lead).

## 7. Member 4: Notifications, Broker, Docker and Pipeline

**Goal:** The whole stack runs with one command, is tested and deployed automatically, and Notifications can run as an event-driven component.

### Modules and code

- **Notifications:** SMS, email and push messages with templates. A failed message is retried 3 times and then marked undelivered. The payment must still complete when the SMS provider is down (hard case 5, FR-22 and FR-23).
- **Design pattern:** **Observer** for notifications, with its own note.
- **Event-driven evolution:** move Notifications (with Member 3 for Reconciliation) behind a message broker or event bus, running in docker compose.
- **Docker:** Dockerfile for each runnable component, one compose file that starts the application, the database, the broker and the mock billers.
- **CI/CD:** on every push build, lint, run all tests, report coverage (failing below 70%) and build images. On `main`, deploy the full stack locally (self-hosted runner or compose on a team laptop), run a health check, and document a rollback step.
- **Performance:** a load-test script for 100 payments per second sustained for 1 minute against the mock billers.
- **Deployment comparison (one page):** local deployment versus two cloud options in cost, scaling and risk.
- **ADRs and quality analysis:** the architecture lead for this phase. Writes ADRs on architecture style and message broker choice, and a one-page analysis of performance, availability and modifiability.

### Tasks checklist

- [ ] Notification event contract agreed with Member 2 by day 2.
- [ ] Notification tests with a failing SMS provider (hard case 5).
- [ ] Broker service in compose and a producer and consumer for notifications.
- [ ] Pipeline with coverage report and image builds on every push.
- [ ] Deploy job on `main`, health check, documented rollback.
- [ ] Load-test script and result saved as a report artifact.
- [ ] Three ADRs (style, communication, data ownership), each comparing at least two options.
- [ ] Observer pattern note.
- [ ] README that lets a stranger run the system with two commands.

## 8. Interfaces to Agree on Day One

To work in parallel, agree these module contracts first (names are suggestions). Changing one later needs a message to the team and a pull request.

| Provider | Contract | Used by |
| --- | --- | --- |
| Accounts and Wallet | holdFunds, releaseHold, finalizeCharge, credit, getBalances | Payment Processing |
| Fees and Commissions | calculateFee(biller, amount, date), calculateCommission(fee) | Payment Processing |
| Fraud Checks | check(account, payment) returns allowed or a rejection reason | Payment Processing |
| Biller Integration | inquire, pay(reference), queryStatus, handleCallback | Payment Processing |
| Notifications | events: PaymentCompleted, PaymentFailed, PaymentUnknown | Payment Processing |
| Reconciliation | uploadSettlementFile, getDifferenceReport | Support endpoints |

## 9. Team Rules

- Every change goes through a pull request reviewed by a teammate. Nobody merges their own work.
- **TDD:** for at least 3 features (suggested: fee strategies, payment state machine, idempotency), commit the failing test first, then the code, then the cleanup, so the history shows it.
- **AI use:** structured prompts (role, context, constraints, output format). Run and test AI code. Name the AI tool in the commit message when it wrote more than half of a change.
- **Prompt log:** at least 5 new entries in total, including at least 5 AI suggestions that were rejected or fixed, with the reason.
- Each pattern note contains: the problem, code before, the AI refactoring prompt and answer, your critique, and the final code.
- Never paste passwords, real personal data or other teams' code into an AI tool.
- Every member must understand all modules. In the discussion each member gets a live change on the team's code (new biller, fee rule or notification channel) and must implement it with a test in 20 minutes.

## 10. Suggested Timeline

| Dates | Goal |
| --- | --- |
| Thu 3 to Sun 6 Dec | Fix Phase 1 leftovers. Agree interfaces (section 8). Create migrations from the ER diagram. Start mock billers and docker compose with database. First failing tests (TDD). |
| Mon 7 to Fri 11 Dec | Light schedule because of the midterm. Wallet and ledger, payment state machine, ElectroCo mock and adapter, CI skeleton with coverage. |
| Sat 12 Dec | Midterm. No project work. |
| Sun 13 to Tue 15 Dec | AquaCo and TopUpNet, fees, fraud chain, notifications, idempotency, callbacks. All 8 hard-case tests written. Integration between modules. |
| Wed 16 Dec | Broker and event-driven notifications and reconciliation. ElectroCo v2 change request. Deploy job, health check, rollback. Load test. |
| Thu 17 Dec | Code freeze. ADRs, pattern notes, deployment comparison, final report, README, demo video recording. Run everything from a clean clone. |
| Fri 18 Dec | Submit in the morning: tag `final`, upload the PDF. Keep buffer, because each late day costs 10%. |

### If time runs short, protect these first

1. Correctness: wallet, ledger, payment life cycle, idempotency, the 8 hard-case tests.
2. The pipeline with coverage above 70% and local deployment.
3. The ElectroCo v2 change with the changed-files proof.
4. Three ADRs and the event-driven notification flow.
5. Optional work (NetCo, refund of completed payments, admin totals) only after all of the above.

## 11. Final Checklist

- [ ] 6 modules working with the database and 3 mock billers.
- [ ] At least 20 REST endpoints in OpenAPI, and at least 10 tables with migrations.
- [ ] All 8 hard-case tests pass in CI.
- [ ] Coverage above 70% on domain logic, reported by the pipeline.
- [ ] TDD history for at least 3 features.
- [ ] 5 pattern notes and the pattern-to-folder table.
- [ ] 3 ADRs, one-page quality analysis, Notifications and Reconciliation event-driven in compose.
- [ ] ElectroCo v2 works and the changed files are listed.
- [ ] Pipeline deploys on `main` with health check and documented rollback.
- [ ] One-page deployment comparison (local versus two cloud options).
- [ ] Final report (maximum 15 pages), with leads named, and the 8-minute demo video.
- [ ] README with two-command run, new prompt log entries, tag `final`, PDF uploaded.
