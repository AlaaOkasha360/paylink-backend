# ADR 0003: Data ownership: each module owns its tables

- **Status:** Accepted (to be reviewed with Member 1, owner of the money tables)
- **Date:** 2026-12-16
- **Deciders:** Architecture lead (Member 4) and Member 1

## Context

PayLink has one PostgreSQL database with at least 10 tables. In a typical framework app any class can join any table. That makes reports easy, but it means a change to the wallet schema can silently break payments, notifications and reconciliation. It also lets someone write to a balance without going through the ledger. The brief requires 100% of money movements to have an audit record (NFR-5) and the ElectroCo change to stay inside one module.

## Decision drivers

1. **Money rules in one place:** balances change only through the wallet module, which writes ledger + audit in the same transaction.
2. **Change isolation:** a module can change its own schema without breaking others.
3. **Simplicity:** one database and one migration history for a small team.

## Options

| | **A. One database, each module owns its tables; others use its port** (chosen) | B. Shared schema, any module reads and writes any table | C. Database per module |
|---|---|---|---|
| Money rules enforced | ✅ only accounts-wallet writes balances/ledger | ❌ any module can bypass the ledger | ✅ |
| Cross-module transactions | ✅ still possible (same database) | ✅ | ❌ needs sagas |
| Reporting / joins | ⚠️ through ports, or read-only queries owned by one module | ✅ free joins | ❌ |
| Operations | ✅ one PostgreSQL | ✅ | ❌ 8+ databases |

## Decision

**Option A.** One PostgreSQL database. Every table has exactly one owning module, and only that module's `repository/` reads or writes it. Other modules use the owner's port.

| Module (owner) | Tables |
|---|---|
| accounts-wallet (M1) | `accounts`, `wallets`, `ledger_entries` |
| biller-catalog (M1) | `billers`, `biller_services` |
| fees-commissions (M1) | `fee_configurations`, `commissions` |
| audit (M1) | `audit_logs` |
| reconciliation (M1) | `settlement_records` |
| payment-processing (M2) | `payments`, `payment_status_logs` |
| biller-integration (M3) | `biller_callback_logs` (optional) |
| notifications (M4) | `notifications` |

Rules:
- **Schema:** one initial migration for all tables (Member 1), stored in `src/lib/db/migrations/`. After that, each owner changes only their own tables. `synchronize` is always off.
- **Foreign keys across modules are allowed** where integrity matters (`payments` → `accounts`, `wallets`, `billers`). They protect the data but are not an invitation to join. Code still goes through ports.
- **Personal data stays with its owner:** notifications stores only `account_id` and gets the phone and language through `AccountContactPort` at send time. Phone numbers are not copied into events or other tables. We rejected an AI suggestion to put `customerPhone` in the payment events for this reason.
- **Money columns:** `NUMERIC(14,2)`, never float (NFR-8).

## Consequences

**Positive**
- The ledger and the audit trail cannot be bypassed, because no other module has access to them.
- Each module's schema can change without breaking the others, as long as its port stays the same.
- Still one transaction for hold + ledger + audit (same database).

**Negative**
- More code: a port method instead of a quick join (for example `getContact` instead of joining `accounts`).
- Reports that span modules (admin totals, reconciliation) need port calls or a read-only query owned by one module.
- The rule is enforced by review, not by database permissions (all modules use one database user).

## How we verify it

- Code review with CODEOWNERS: a change in `model/` or `repository/` of a module requests its owner.
- Import scan of `src/app` (16 Dec 2026): **no** module imports another module's `model/`, `repository/` or `service/`. The only cross-module imports are ports: `biller-integration → payment-processing/interface` and `notifications → accounts-wallet/interface`.
- NFR-5 SQL check after the test suite: `ledger_entries` without an `audit_logs` row = 0.
