# PayLink Hard-Case Traceability Table (Section 2.7)

> Maintained by Member 3 (Abdelsalam — Requirements & Product Lead).
> All 8 hard cases from Brief Section 2.7 plus NFR-5 audit consistency and duplicate biller-result concurrency are automated and passing on `main`.

| # | Hard Case (Brief Section 2.7) | Required Outcome | Owner | Support | Automated Test File | Status |
|---:|---|---|---|---|---|---|
| 1 | The mobile app sends the same payment twice because the network was slow | One payment, one charge; second request returns the first result | Member 2 (Hana) | Member 1 | `test/hard-cases/hard-case-1-double-charge.spec.ts` | **Passing** |
| 2 | ElectroCo takes 12 seconds to answer | Payment becomes `Unknown`, customer is told it is being processed, money stays held; retried at 1, 5, 15 min | Member 3 (Abdelsalam) | Member 2 | `test/hard-cases/hard-case-2-electroco-timeout.spec.ts` | **Passing** |
| 3 | AquaCo refuses with an error code | Payment becomes `Failed`, hold is released, customer gets an SMS with a clear reason | Member 3 (Abdelsalam) | Member 4 | `test/hard-cases/hard-case-3-aquaco-refusal.spec.ts` | **Passing** |
| 4 | Two payments from the same wallet arrive at the same moment and balance covers only one | One succeeds, the other is `Rejected`; balance never goes negative | Member 1 (Sayed) | Member 2 | `test/hard-cases/hard-case-4-concurrent-payments.spec.ts` | **Passing** |
| 5 | The SMS provider is down when a payment completes | Payment still completes; SMS is retried 3 times then marked `UNDELIVERED` | Member 4 (Alaa) | Member 2 | `test/hard-cases/hard-case-5-sms-provider-down.spec.ts` | **Passing** |
| 6 | TopUpNet calls the callback twice with `"success"` | Payment completes once; second callback is ignored and logged | Member 3 (Abdelsalam) | Member 2 | `test/hard-cases/hard-case-6-topupnet-duplicate-callback.spec.ts` | **Passing** |
| 7 | The nightly settlement file lists a payment PayLink has as `Failed` | Difference is flagged in reconciliation report for support review; status not auto-changed | Member 1 (Sayed) | Member 3 | `test/hard-cases/hard-case-7-reconciliation-mismatch.spec.ts` | **Passing** |
| 8 | A new biller must be added | Only a new integration and configuration are added; existing modules unchanged | Member 3 (Abdelsalam) | Member 4 | `test/hard-cases/hard-case-8-add-new-biller.spec.ts` | **Passing** |

### Additional Cross-Cutting Invariant Tests

| Check | Requirement | Owner | Automated Test File | Status |
|---|---|---|---|---|
| **NFR-5** | 100% of ledger movements have an audit record in the same DB transaction (0 unaudited) | Member 1 (Sayed) | `test/hard-cases/audit-consistency.spec.ts` | **Passing** |
| **Duplicate Result** | Duplicate/competing biller results (callback, retry, settlement) never double-apply or corrupt state | Member 2 (Hana) | `test/hard-cases/duplicate-biller-result.spec.ts` | **Passing** |
| **DI Wiring & Admin API** | `DI_TOKENS.UNKNOWN_PAYMENT_SCHEDULER` bound to `RetrySchedulerService`; `FraudCheckService` singleton shared with `/admin/config/limits` | Member 3 (Abdelsalam) | `test/integration/final-wiring-swagger.spec.ts` | **Passing** |
