# PayLink Backend

Backend for the PayLink bill-payment and wallet platform (Year Work Project).

## Stack (fixed for Phase 2)

- NestJS 12 (TypeScript, Node 24), PostgreSQL 16, TypeORM
- Lint: oxlint · Tests: Jest · CI: GitHub Actions (`build-lint-test`)

## Getting started (two commands)

```bash
cp .env.example .env
docker compose up --build
```

Verify the service is up:

```bash
curl localhost:3000/health   # {"status":"ok", ... "database":{"status":"up"}}
```

API documentation (Swagger UI): <http://localhost:3000/docs> (OpenAPI JSON at `/docs-json`).

Local development without Docker:

```bash
npm ci
npm run lint && npm run build && npm test
```

Do not commit `.env` or real secrets.

## Repository layout

- `src/app/<feature>/` — feature modules (`accounts-wallet`, `biller-catalog`, `fees-commissions`, `audit`, `reconciliation`, `payment-processing`, `fraud-checks`, `biller-integration`, `notifications`, `health`), each with layer sub-folders (`controller/`, `dto/`, `interface/`, `enum/`, `model/`, `repository/`, `service/`, `validation/`, plus `domain/` where applicable).
- `src/lib/` — shared infrastructure (`auth`, `config`, `db/migrations`, `di`, `error`, `event`, `interface`, `media`, `utils/money.ts`, `validation`).
- `src/pkg/` — reusable biller-neutral providers (`broker`, `sms`, `push`, `email`, `http-client`, `clock`).
- `src/**/*.spec.ts` — unit tests sit next to the file they test.
- `test/` — `integration/`, `hard-cases/`, and `load/` tests.
- `mock-billers/` — mock servers for ElectroCo, AquaCo, TopUpNet (and optional NetCo).
- `docs/` — requirements, Mermaid design sources, ADRs, pattern notes, deployment comparison, prompt log, and final report.
- `.github/workflows/ci.yml` — lint, build, test, coverage, and Docker image build on every push and PR.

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
