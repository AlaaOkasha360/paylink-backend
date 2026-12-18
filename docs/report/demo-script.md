# PayLink Phase 2 — 8-Minute Demo Video Script

> Owner: Member 3 (Abdelsalam — Requirements & Product Lead)
> Requirement (Brief Section 4.9): Maximum 8 minutes — pay a bill through a mock biller, show a failed payment being refunded, then show the pipeline deploying.

---

## Before recording (not in the video)
Do this on the laptop that runs the self-hosted runner, so Act 4 can deploy to the same stack.
1. Keep the laptop awake and online. If you have your own `.env`, back it up: step 2 of the introduction overwrites it.
2. Use the same Compose project name as the pipeline in **every terminal you use**. Without it, Docker starts a second stack and both want port 3000:
   ```bash
   export COMPOSE_PROJECT_NAME=paylink
   ```
3. Start from an empty database. **This deletes all local PayLink data, including the load-test payments:**
   ```bash
   docker compose down -v
   docker compose build
   ```
4. Have a small approved pull request ready. Merging it in Act 4 starts a real deployment.
5. For a second take, repeat step 3.

---

## 0:00 – 0:45 | Introduction, Two-Command Clean Startup & Seeding
1. Introduce the team and rotated Phase 2 lead roles (M1 Sayed: Quality & DevOps Lead, M2 Hana: Payment Engine Lead, M3 Abdelsalam: Requirements & Product Lead, M4 Alaa: Architecture Lead).
2. Run the two startup commands from `README.md`:
   ```bash
   cp .env.example .env
   docker compose up --build
   ```
3. In a second terminal (set `COMPOSE_PROJECT_NAME` there too), verify `/health` (`app`, `database`, `broker` all `up`), seed the 3 default billers, and briefly open Swagger UI at `http://localhost:3000/docs` showing all **29 documented REST endpoints**:
   ```bash
   curl -s http://localhost:3000/health
   ./scripts/seed-billers.sh
   ```
   *(Tip: you can also run `node scripts/paylink-cli.mjs demo` to demonstrate the CLI client.)*

## 0:45 – 3:00 | Act 1: Pay a Bill Through a Mock Biller (ElectroCo)
1. Register Sara's account, save `ACCOUNT_ID`, and top up her wallet to `500.00 EGP`:
   ```bash
   ACCOUNT_ID=$(curl -s -X POST http://localhost:3000/accounts \
     -H 'Content-Type: application/json' \
     -d '{"fullName":"Sara Ahmed","email":"sara-'$(date +%s)'@example.com","phone":"+201012345678","locale":"en"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).id)")

   curl -s -X PATCH "http://localhost:3000/accounts/${ACCOUNT_ID}/verify" \
     -H 'Content-Type: application/json' \
     -d '{"approved":true,"actorId":"admin-1","reason":"KYC verified"}'

   curl -s -X POST "http://localhost:3000/wallets/${ACCOUNT_ID}/top-ups" \
     -H 'Content-Type: application/json' \
     -d '{"amount":"500.00","method":"SIMULATED_CARD"}'
   ```
2. Call `POST /payments/inquire` for ElectroCo meter `123456` → returns bill `350.00 EGP`, fixed fee `2.50 EGP`, total `352.50 EGP`:
   ```bash
   curl -s -X POST http://localhost:3000/payments/inquire \
     -H 'Content-Type: application/json' \
     -H "x-account-id: ${ACCOUNT_ID}" \
     -d '{"billerCode":"electroco","serviceType":"ELECTRICITY","billIdentifier":"123456"}'
   ```
3. Call `POST /payments` with `Idempotency-Key: demo-pay-1` → succeeds (`COMPLETED`), balance becomes `available: 147.50`, `held: 0.00`:
   ```bash
   curl -s -X POST http://localhost:3000/payments \
     -H 'Content-Type: application/json' \
     -H "x-account-id: ${ACCOUNT_ID}" \
     -H 'Idempotency-Key: demo-pay-1' \
     -d '{"billerCode":"electroco","serviceType":"ELECTRICITY","billIdentifier":"123456","amount":"350.00"}'
   ```
4. Send the exact same request again with `Idempotency-Key: demo-pay-1` (Hard Case 1) → returns the identical `paymentReference` with zero extra charge. This also saves the reference for step 5:
   ```bash
   PAY_REF=$(curl -s -X POST http://localhost:3000/payments \
     -H 'Content-Type: application/json' \
     -H "x-account-id: ${ACCOUNT_ID}" \
     -H 'Idempotency-Key: demo-pay-1' \
     -d '{"billerCode":"electroco","serviceType":"ELECTRICITY","billIdentifier":"123456","amount":"350.00"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).paymentReference)")
   echo "$PAY_REF"
   ```
5. Show wallet balance, ledger entries (`HOLD`, `FINAL_CHARGE`, `FEE_INCOME`), support history, and the SMS and push messages:
   ```bash
   curl -s "http://localhost:3000/wallets/${ACCOUNT_ID}/balance"
   curl -s "http://localhost:3000/wallets/${ACCOUNT_ID}/transactions"
   curl -s "http://localhost:3000/support/payments/${PAY_REF}" -H 'x-role: SUPPORT' -H 'x-actor-id: support-1'
   curl -s "http://localhost:3000/notifications/payment/${PAY_REF}"
   ```

## 3:00 – 5:15 | Act 2: Failed Payment Refunded (AquaCo SOAP/XML) + Timeout Highlight
1. Top up Sara's wallet by another `500.00 EGP` so she can cover the `180.00 + 2.50 = 182.50 EGP` water bill (`available: 647.50`):
   ```bash
   curl -s -X POST "http://localhost:3000/wallets/${ACCOUNT_ID}/top-ups" \
     -H 'Content-Type: application/json' \
     -d '{"amount":"500.00","method":"SIMULATED_CARD"}'
   ```
2. Instruct the AquaCo mock to let inquiry succeed (`180.00 EGP`) and refuse the **payment** SOAP call with `AQUA_ERR_ACCOUNT_SUSPENDED` (Hard Case 3):
   ```bash
   curl -s -X POST http://localhost:4002/__control/behavior \
     -H 'Content-Type: application/json' \
     -d '{"delayMs":500,"failNextPay":true,"errorCode":"AQUA_ERR_ACCOUNT_SUSPENDED","errorMessage":"Water subscriber account is suspended"}'

   AQUA_REF=$(curl -s -X POST http://localhost:3000/payments \
     -H 'Content-Type: application/json' \
     -H "x-account-id: ${ACCOUNT_ID}" \
     -H 'Idempotency-Key: demo-aqua-fail-1' \
     -d '{"billerCode":"aquaco","serviceType":"WATER","billIdentifier":"WTR-100","amount":"180.00"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).paymentReference)")
   ```
3. Show the payment moved `Initiated → FundsHeld → SentToBiller → Failed → Refunded`, the `RELEASE_HOLD` ledger entry returned `182.50 EGP` (`available: 647.50`, `held: 0.00`), and the customer got an SMS and a push message with a plain-language reason:
   ```bash
   curl -s "http://localhost:3000/support/payments/${AQUA_REF}" -H 'x-role: SUPPORT' -H 'x-actor-id: support-1'
   curl -s "http://localhost:3000/wallets/${ACCOUNT_ID}/balance"
   curl -s "http://localhost:3000/notifications/payment/${AQUA_REF}"
   ```
4. *(Reset AquaCo: `curl -s -X POST http://localhost:4002/__control/reset`.)*
5. Briefly demonstrate ElectroCo 12 s timeout on `pay` (Hard Case 2). The request takes 10 seconds, so talk over it. Funds stay held in `UNKNOWN` (`available: 295.00`, `held: 352.50`, never auto-refunded) and are queued for `1/5/15m` retries:
   ```bash
   curl -s -X POST http://localhost:4001/__control/behavior \
     -H 'Content-Type: application/json' \
     -d '{"payDelayMs":12000}'

   curl -s -X POST http://localhost:3000/payments \
     -H 'Content-Type: application/json' \
     -H "x-account-id: ${ACCOUNT_ID}" \
     -H 'Idempotency-Key: demo-electro-timeout-1' \
     -d '{"billerCode":"electroco","serviceType":"ELECTRICITY","billIdentifier":"123456","amount":"350.00"}'

   curl -s "http://localhost:3000/wallets/${ACCOUNT_ID}/balance"
   curl -s -X POST http://localhost:4001/__control/reset
   ```
   *(Mention TopUpNet duplicate callback Hard Case 6 is covered by the automated integration test suite.)*

## 5:15 – 6:30 | Act 3: ElectroCo API v2 Change Request Proof
1. Switch to v2, restart only the app, and pay meter `654321` (`125.50 EGP`). The mock's request log shows the v2 endpoint `/v2/settlements` and integer `amount_piasters: 12550`; it rejects requests without a valid HMAC-SHA256 signature:
   ```bash
   sed -i 's/^ELECTROCO_API_VERSION=.*/ELECTROCO_API_VERSION=v2/' .env
   docker compose up -d --wait app

   curl -s -X POST http://localhost:3000/payments \
     -H 'Content-Type: application/json' \
     -H "x-account-id: ${ACCOUNT_ID}" \
     -H 'Idempotency-Key: demo-v2-1' \
     -d '{"billerCode":"electroco","serviceType":"ELECTRICITY","billIdentifier":"654321","amount":"125.50"}'

   curl -s http://localhost:4001/__control/requests
   ```
2. Show `git diff --name-only` on the `feat/electroco-v2` PR (#17) proving **only** `src/app/biller-integration/adapter/electroco/` changed inside `src/`:
   ```bash
   git diff --name-only 67a6a4b^1 67a6a4b -- src
   ```

## 6:30 – 8:00 | Act 4: CI/CD Pipeline, Coverage Gate & Local Deployment
1. Merge the prepared pull request and open GitHub Actions on `main`. The pipeline takes about 2.5 minutes, so show a finished run while it works (or cut the wait): `build-lint-test` (lint, build, 336 tests, 96.92% line coverage against a 70% gate), `images` (app + 3 mock billers), and `deploy` on the self-hosted runner, ending with the `/health` check.
2. Show the `Load test` workflow result: 6,000 of 6,000 payments at 100/s for 60 s, 0% errors, p95 322 ms. Mention that the first run froze the app and exposed a connection-pool deadlock, fixed in PR #28. Then show `scripts/rollback.sh` and `docs/deployment/rollback.md`.
3. Wrap up with key Phase 2 lessons from `docs/prompt-log.md`.
