# PayLink Phase 2 — 8-Minute Demo Video Script

> Owner: Member 3 (Abdelsalam — Requirements & Product Lead)
> Requirement (Brief Section 4): Maximum 8 minutes — pay a bill through a mock biller, show a failed payment being refunded, then show the pipeline deploying.

---

## 0:00 – 0:45 | Introduction & Two-Command Clean Startup
1. Introduce the team and rotated Phase 2 lead roles (M1 Sayed: Quality & DevOps Lead, M2 Hana: Payment Engine Lead, M3 Abdelsalam: Requirements & Product Lead, M4 Alaa: Architecture Lead).
2. Run the two startup commands from `README.md`:
   ```bash
   cp .env.example .env
   docker compose up --build
   ```
3. Hit `GET /health` showing `app`, `database` (PostgreSQL 16), and `broker` all `up`, and briefly open Swagger/OpenAPI showing 25 documented endpoints.

## 0:45 – 3:00 | Act 1: Pay a Bill Through a Mock Biller (ElectroCo)
1. Register/verify Sara's account and top up wallet to `500.00 EGP`; call `GET /wallets/:id/balance` (`available: 500.00`, `held: 0.00`).
2. Call `POST /payments/inquire` for ElectroCo meter `123456` → returns bill `350.00 EGP`, fixed fee `2.50 EGP`, total `352.50 EGP`.
3. Call `POST /payments` with an `Idempotency-Key` → succeeds (`COMPLETED`), balance becomes `available: 147.50`, `held: 0.00`.
4. Show ledger entries (`HOLD`, `FINAL_CHARGE`, `FEE_INCOME`), matching audit records, and SMS/push notification record via `GET /notifications/payment/:ref`.
5. Replay the exact same `POST /payments` with the same `Idempotency-Key` (Hard Case 1) → returns original result with zero extra charge.

## 3:00 – 5:15 | Act 2: Failed Payment Refunded (AquaCo SOAP/XML) + Timeout / Duplicate Callback Highlights
1. Trigger AquaCo overpayment (Hard Case 3): attempt to pay `200.00 EGP` on water subscriber `WTR-100` (bill due `180.00 EGP`).
2. Show AquaCo mock returning SOAP Fault `AQUA_ERR_OVERPAYMENT`, PayLink translating it into plain English (`Payment amount exceeds the water bill amount due`), moving payment `SentToBiller -> Failed -> Refunded`, releasing the hold via `RELEASE_HOLD` ledger entry back to `availableBalance`, and logging the SMS notification with clear reason.
3. Briefly show TopUpNet duplicate callback handling (Hard Case 6) and ElectroCo 12s timeout leaving funds held in `Unknown` (Hard Case 2) with 1/5/15m retry proof.

## 5:15 – 6:30 | Act 3: ElectroCo API v2 Change Request Proof
1. Switch `ELECTROCO_API_VERSION=v2` in `.env` and send a live ElectroCo payment — show request payload using new v2 field names, amounts in piasters (`35000`), and `X-ElectroCo-Signature` HMAC-SHA256 header verified by the mock server.
2. Show `git diff --name-only` on the ElectroCo v2 PR proving **only** `src/app/biller-integration/adapter/electroco/` changed in production app code.

## 6:30 – 8:00 | Act 4: CI/CD Pipeline, Coverage Gate & Local Deployment
1. Show GitHub Actions workflow run on `main`: lint (`oxlint`), build, unit + integration + all 8 hard-case tests, coverage >= 70%, Docker image builds, local deploy job, and `/health` verification.
2. Briefly highlight the load-test artifact (100 payments/s for 60s) and documented rollback command.
3. Wrap up with key Phase 2 lessons about AI-assisted engineering from `docs/prompt-log.md`.
