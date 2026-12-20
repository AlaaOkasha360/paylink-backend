# PayLink Backend

Backend for the PayLink bill-payment and wallet platform (Year Work Project).

## Stack (fixed for Phase 2)

- NestJS 12 (TypeScript, Node 24), PostgreSQL 16, TypeORM
- RabbitMQ 4 for domain events (Notifications, Reconciliation)
- Lint: oxlint · Tests: Jest · Load test: k6 · CI/CD: GitHub Actions

## Getting started (two commands)

Requires Docker with the compose plugin.

```bash
cp .env.example .env
docker compose up --build
```

This starts the whole system and waits for each part to be healthy:

| Service | URL | What it is |
|---|---|---|
| `app` | <http://localhost:3000> | PayLink API |
| | <http://localhost:3000/docs> | Swagger UI (OpenAPI JSON at `/docs-json`) |
| | <http://localhost:3000/health> | Health of the app, database and broker (503 if one is down) |
| `db` | `localhost:5432` | PostgreSQL 16 |
| `broker` | <http://localhost:15672> | RabbitMQ management UI (user and password from `.env`: `BROKER_DEFAULT_USER` / `BROKER_DEFAULT_PASS`) |
| `electroco` | <http://localhost:4001> | ElectroCo mock biller (REST JSON, API v1 and v2) |
| `aquaco` | <http://localhost:4002> | AquaCo mock biller (SOAP-style XML, 2–4 s) |
| `topupnet` | <http://localhost:4003> | TopUpNet mock biller (asynchronous, calls back `/callbacks/topupnet`) |
| `netco` | <http://localhost:4004> | NetCo mock biller (daily batch CSV upload & next-morning result file) |

The mocks can be told to fail, slow down or send duplicate callbacks through their `/__control/*` endpoints (used by the hard-case tests; not part of the PayLink API).

Seed the four default billers (`electroco`, `aquaco`, `topupnet`, `netco`) into a fresh database (idempotent) or run an end-to-end demo via the included zero-dependency CLI client:

```bash
./scripts/seed-billers.sh
node scripts/paylink-cli.mjs demo   # or: node scripts/paylink-cli.mjs help
```

Stop with `docker compose down` (add `-v` to also delete the database and broker data).

## Tests

```bash
npm ci
npm run lint && npm run build
npm test            # unit, integration (test/integration) and hard-case (test/hard-cases) tests
npm run test:cov    # same, with coverage; fails below 70% lines on domain and service code
npm run test:load   # NFR-2 load test with k6 (Docker) against a running stack
```

No database or broker is needed for `npm test`: the event bus runs in memory (`EVENT_BUS_DRIVER=memory`, the default), and repositories are mocked. Docker compose sets `EVENT_BUS_DRIVER=rabbitmq`.

## Pipeline and deployment

- Every push and pull request: lint, build, all tests with the 70% coverage gate, and a build of every image (`.github/workflows/ci.yml`).
- Every push to `main`: the stack is deployed on the team laptop by a self-hosted runner (`scripts/deploy.sh`). The script waits for healthy containers, calls `/health`, and rolls the app back to the previous image automatically if it fails.
- Manual rollback: `scripts/rollback.sh [version]`. See [docs/deployment/rollback.md](docs/deployment/rollback.md) and [runner setup](docs/deployment/self-hosted-runner.md).
- Load test: the manual "Load test" workflow in the Actions tab.

## Documentation

- Requirements: [docs/requirements.md](docs/requirements.md) · Design diagrams: [docs/design/](docs/design/)
- Architecture decisions: [docs/adr/](docs/adr/) · Pattern notes: [docs/patterns/](docs/patterns/)
- Quality analysis and deployment comparison: [docs/deployment/](docs/deployment/)
- Report material: [docs/report/](docs/report/) · Prompt log: [docs/prompt-log.md](docs/prompt-log.md)

Do not commit `.env` or real secrets.

## Repository layout

- `src/app/<feature>/` — feature modules (`accounts-wallet`, `biller-catalog`, `fees-commissions`, `audit`, `reconciliation`, `payment-processing`, `fraud-checks`, `biller-integration`, `notifications`, `health`), each with layer sub-folders (`controller/`, `dto/`, `interface/`, `enum/`, `model/`, `repository/`, `service/`, `validation/`, plus `domain/` where applicable).
- `src/lib/` — shared infrastructure (`auth`, `config`, `db/migrations`, `di`, `error`, `event`, `interface`, `media`, `utils/money.ts`, `validation`).
- `src/pkg/` — reusable biller-neutral providers (`broker`, `sms`, `push`, `email`, `http-client`, `clock`).
- `src/**/*.spec.ts` — unit tests sit next to the file they test.
- `test/` — `integration/`, `hard-cases/`, and `load/` tests.
- `mock-billers/` — mock servers for ElectroCo, AquaCo, TopUpNet, and NetCo.
- `docs/` — requirements, Mermaid design sources, ADRs, pattern notes, deployment comparison, prompt log, and final report.
- `.github/workflows/` — `ci.yml` (lint, build, tests with coverage, image builds, deploy on `main`) and `load-test.yml` (manual k6 run).
- `scripts/` — `deploy.sh`, `rollback.sh`, `load-test.sh`, `seed-billers.sh`, `paylink-cli.mjs`.

## Dependency rules

```text
controller  -> service, dto
service     -> repository, domain, other modules' interface/ (via DI tokens), lib, pkg
repository  -> model, lib/db
domain      -> lib/utils only (pure)
lib         -> nothing from app or pkg
pkg         -> lib only
```

- A module must **not** import another module's `service`, `repository`, or `model`. Import only its `interface/` port and inject it using its token from `src/lib/di/tokens.ts`.
- All biller-specific code (DTOs, mappers, error codes, signing) lives only in `src/app/biller-integration/adapter/<biller>/`.
- Use **Merge commit** or **Rebase merge** (never Squash) so TDD commit history is preserved.
