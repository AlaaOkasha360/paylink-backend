# PayLink Hard-Case Traceability Table (Section 2.7)

> Maintained by Member 3 (Abdelsalam — Requirements & Product Lead).
> Members 1, 2, and 4: update your automated test file paths once merged on `main`.

| # | Hard Case (Brief Section 2.7) | Required Outcome | Owner | Support | Automated Test File | Status |
|---|---|---|---|---|---|---|
| 1 | The mobile app sends the same payment twice because the network was slow | One payment, one charge; second request returns the first result | Member 2 (Hana) | Member 1 | *Pending Member 2 PR* (`test/hard-cases/hard-case-1-*.spec.ts`) | Pending |
| 2 | ElectroCo takes 12 seconds to answer | Payment becomes `Unknown`, customer is told it is being processed, money stays held; retried at 1, 5, 15 min | Member 3 (Abdelsalam) | Member 2 | `test/hard-cases/hard-case-2-electroco-timeout.spec.ts` | Passing (adapter + mock + retry; wire full orchestration when M2 merges) |
| 3 | AquaCo refuses with an error code | Payment becomes `Failed`, hold is released, customer gets an SMS with a clear reason | Member 3 (Abdelsalam) | Member 4 | `test/hard-cases/hard-case-3-aquaco-refusal.spec.ts` | Passing (SOAP/XML fault translation + NFR-3 outage isolation; wire live SMS when M4 merges) |
| 4 | Two payments from the same wallet arrive at the same moment and balance covers only one | One succeeds, the other is `Rejected`; balance never goes negative | Member 1 (Sayed) | Member 2 | *Pending Member 1 PR* (`test/hard-cases/hard-case-4-*.spec.ts`) | Pending |
| 5 | The SMS provider is down when a payment completes | Payment still completes; SMS is retried 3 times then marked `UNDELIVERED` | Member 4 (Alaa) | Member 2 | *Pending Member 4 PR* (`test/hard-cases/hard-case-5-*.spec.ts`) | Pending |
| 6 | TopUpNet calls the callback twice with `"success"` | Payment completes once; second callback is ignored and logged | Member 3 (Abdelsalam) | Member 2 | `test/hard-cases/hard-case-6-topupnet-duplicate-callback.spec.ts` | Passing (real NestJS `POST /callbacks/topupnet` + TopUpNet mock) |
| 7 | The nightly settlement file lists a payment PayLink has as `Failed` | Difference is flagged in reconciliation report for support review; status not auto-changed | Member 1 (Sayed) | Member 3 | *Pending Member 1 PR* (`test/hard-cases/hard-case-7-*.spec.ts`) | Pending |
| 8 | A new biller must be added | Only a new integration and configuration are added; existing modules unchanged | Member 3 (Abdelsalam) | Member 4 | `test/hard-cases/hard-case-8-add-new-biller.spec.ts` | Passing |
