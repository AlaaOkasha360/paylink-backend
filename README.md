# PayLink Backend

Backend for the PayLink bill-payment and wallet platform (Year Work Project).

## Stack (fixed for Phase 2)

- NestJS 12 (TypeScript, Node 24), PostgreSQL 16, TypeORM
- Lint: oxlint · Tests: Jest · CI: GitHub Actions (`build-lint-test`)

## Getting started

```bash
cp .env.example .env
docker compose up --build
curl localhost:3000/health   # {"status":"ok", ... "database":{"status":"up"}}
```

Local development without Docker:

```bash
npm ci
npm run lint && npm run build && npm test
```

Do not commit `.env` or real secrets.

## Repository layout

- `src/health/` — `/health` endpoint (checks the database connection).
- `src/<module>/` — application modules (accounts/wallet, biller catalog, payment processing, biller integration, fees/commissions, notifications, fraud checks, reconciliation); implemented in Phase 2.
- `src/**/*.spec.ts` — unit tests live next to the code they test.
- `mock-billers/` — Phase 2 mock integrations for ElectroCo, AquaCo and TopUpNet.
- `migrations/` — database schema migrations.
- `docs/requirements.md` — problem summary, stakeholders, user stories, NFRs, ambiguities (Members 1 and 2).
- `docs/design/` — Mermaid diagram sources; rendered images in `docs/design/images/` (Member 3).
- `docs/prompt-log.md` — shared prompt log, consolidated by Member 4.
- `docs/adr/` — architecture decision records (Phase 2).
- `.github/workflows/ci.yml` — lint, build, test and Docker build on every push and PR.