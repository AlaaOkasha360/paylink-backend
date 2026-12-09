# PayLink Backend — Repository Structure

```text
paylink-backend/
├── package.json tsconfig.json tsconfig.build.json nest-cli.json
├── .env.example Dockerfile docker-compose.yml README.md
├── .github/
│   ├── workflows/ci.yml
│   ├── CODEOWNERS
│   └── pull_request_template.md
├── docs/
│   ├── requirements.md
│   ├── prompt-log.md
│   ├── phase2-plan.md
│   ├── design/
│   ├── adr/
│   ├── patterns/
│   ├── deployment/
│   └── report/
├── test/
│   ├── integration/
│   ├── hard-cases/
│   └── load/
├── mock-billers/
│   ├── electroco/
│   ├── aquaco/
│   ├── topupnet/
│   └── netco/
├── docker/
├── scripts/
└── src/
    ├── main.ts
    ├── app.module.ts
    ├── app/
    │   ├── accounts-wallet/       # Member 1 (+ domain/ledger/)
    │   ├── biller-catalog/        # Member 1
    │   ├── fees-commissions/      # Member 1 (+ domain/strategy/)
    │   ├── audit/                 # Member 1
    │   ├── reconciliation/        # Member 1 (+ parser/)
    │   ├── payment-processing/    # Member 2 (+ domain/state/)
    │   ├── fraud-checks/          # Member 2 (+ domain/rule/)
    │   ├── biller-integration/    # Member 3 (+ adapter/{electroco/{v1,v2},aquaco,topupnet,netco}, factory/, command/)
    │   ├── notifications/         # Member 4 (+ observer/, template/)
    │   └── health/                # Member 4 (Terminus /health)
    ├── lib/
    │   ├── auth/                  # role guards (customer, agent, admin, support)
    │   ├── config/                # typed configuration (limits, fees, timeouts, retries)
    │   ├── db/                    # data-source.ts, migrations/, abstract repository
    │   ├── di/                    # injection tokens for module ports
    │   ├── error/                 # exception filters and domain errors
    │   ├── event/                 # event bus contract and event types
    │   ├── interface/             # shared request and payload contracts
    │   ├── media/                 # file upload handling (settlement file)
    │   ├── utils/                 # exact-decimal Money type and helpers
    │   └── validation/            # shared validators and pipes
    └── pkg/
        ├── broker/                # RabbitMQ or Redis Streams client provider
        ├── sms/                   # real and fake SMS providers
        ├── push/                  # real and fake push providers
        ├── email/                 # real and fake email providers
        ├── http-client/           # HTTP client with timeout (biller-neutral)
        └── clock/                 # injectable time provider (fake clock in tests)
```

## Inside Every Feature Module (`src/app/<feature>/`)

```text
src/app/<feature>/
├── controller/       # HTTP controllers
├── dto/              # request and response DTOs, OpenAPI schemas
├── interface/        # the module's public port (the only thing other modules import)
├── enum/             # enums (statuses, types, reasons)
├── model/            # TypeORM entities
├── repository/       # all database access
├── service/          # business logic and orchestration
├── validation/       # validation configuration
├── domain/           # pure rules, no DB and no HTTP (where applicable)
└── <feature>.module.ts
```
