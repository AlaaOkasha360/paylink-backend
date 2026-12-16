# ElectroCo API v2 Change Request — Isolation Proof

- **Owner:** Member 3 (Abdelsalam)
- **Branch / PR:** `feat/electroco-v2` (dedicated Pull Request separated from `feat/biller-integration`)
- **Brief Reference:** Section 2.4 & Section 4 (Deliverable 5 — 5 points)

---

## 1. Change Summary

ElectroCo announced API v2 with three breaking changes:
1. **Renamed fields & routes:**
   - Inquiry: `GET /v2/accounts/:meterId/invoice` (`meter_id`, `amount_piasters`, `subscriber_name`, `invoice_ref`)
   - Payment: `POST /v2/settlements` (`client_tx_id`, `meter_id`, `amount_piasters` → `settlement_state`, `provider_tx_id`)
   - Status Query: `GET /v2/settlements/:clientTxId`
2. **Amounts in integer piasters (multiply by 100):**
   - Outgoing amounts use exact `Number(billAmount.toPiasters())` (BigInt-backed `Money`, zero floating-point multiplication).
   - Incoming `amount_piasters` converts via `Money.fromPiasters(payload.amount_piasters)`.
3. **HMAC-SHA256 request signing on every request:**
   - Headers: `X-ElectroCo-Timestamp` and `X-ElectroCo-Signature` computed as `HMAC-SHA256(ELECTROCO_SIGNING_SECRET, "${METHOD}\n${PATH}\n${TIMESTAMP}\n${RAW_BODY}")`.

---

## 2. Exact Changed Files (`git diff --name-only`)

### Production application code (`src/`):
```text
src/app/biller-integration/adapter/electroco/electroco.adapter.ts
src/app/biller-integration/adapter/electroco/v2/electroco-v2.adapter.spec.ts
src/app/biller-integration/adapter/electroco/v2/electroco-v2.adapter.ts
```

**Proof that all other modules are completely untouched:**
- `src/app/accounts-wallet/` — **0 files changed**
- `src/app/biller-catalog/` — **0 files changed**
- `src/app/fees-commissions/` — **0 files changed**
- `src/app/audit/` — **0 files changed**
- `src/app/reconciliation/` — **0 files changed**
- `src/app/payment-processing/` — **0 files changed**
- `src/app/fraud-checks/` — **0 files changed**
- `src/app/notifications/` — **0 files changed**
- `src/app/biller-integration/factory/` & `biller-integration.module.ts` — **0 files changed**
- `src/lib/` & `src/pkg/` — **0 files changed**

### Matching Mock Server, Integration Test & Configuration (Named Separately per Plan)
- **Mock server:** `mock-billers/electroco/server.js` (added `/v2/*` routes with `crypto.timingSafeEqual` HMAC-SHA256 verification while keeping `/v1/*` backward compatible)
- **Integration test:** `test/integration/electroco-v2.spec.ts` (verifies end-to-end signed v2 inquiry/pay/status, piasters wire payload `35000`, `401 INVALID_SIGNATURE` rejection with wrong secret, and v1 backward compatibility)
- **Configuration (already present in `.env.example` & `src/lib/config/app.config.ts`, 0 edits needed in this PR):**
  - `ELECTROCO_API_VERSION=v2`
  - `ELECTROCO_SIGNING_SECRET=<secret>`
