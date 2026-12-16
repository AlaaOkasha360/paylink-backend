# ADR 0002: How modules communicate: synchronous ports plus domain events over RabbitMQ

- **Status:** Accepted
- **Date:** 2026-12-16
- **Deciders:** Architecture lead (Member 4) with the team

## Context

Inside the modular monolith ([ADR 0001](0001-architecture-style.md)), some interactions need an answer *now*: payment must know whether funds were held, what the fee is, whether fraud rules allow the payment. Others are reactions that must never slow down or break a payment: sending an SMS when a payment completes, reconciling a settlement file. The brief also requires Notifications and Reconciliation to be "evolved through a message broker or event bus, running in docker compose". Hard case 5 requires the payment to complete even if the SMS provider is down.

## Decision drivers

1. A payment's result must not depend on Notifications or Reconciliation being up or fast.
2. No circular dependency between payment-processing and biller-integration.
3. Events survive an app restart (durable delivery for notifications).
4. Tests and CI must not need a running broker.

## Options

| | **A. Ports for commands/queries + domain events for reactions** (chosen) | B. Only synchronous calls through ports | C. Only events (everything asynchronous) |
|---|---|---|---|
| Payment independent of SMS | ✅ payment only publishes `PaymentCompleted` | ❌ payment waits for, and can fail on, the SMS | ✅ |
| Simple reasoning about money flows | ✅ hold/charge stay synchronous and transactional | ✅ | ❌ holds and charges become eventual, hard to keep exact |
| Durable delivery | ✅ RabbitMQ durable queues | n/a | ✅ |
| Moving parts | ⚠️ adds a broker | ✅ none | ❌ broker on every path |

## Decision

**Option A.**

- **Synchronous ports** for anything the caller needs an answer to: `WalletPort`, `FeeCalculatorPort`, `FraudCheckPort`, `AuditPort`, `BillerAdapter`, `AccountContactPort`. Biller results flow back through `PaymentResultPort`, so biller-integration never imports payment code (no cycle).
- **Domain events** for reactions: `PaymentCompleted`, `PaymentFailed`, `PaymentUnknown`, `SettlementUploaded` (`src/lib/event/domain-events.ts`), published through the `DomainEventBus` port (Observer pattern, `docs/patterns/observer.md`).
- **Two bus implementations, chosen by `EVENT_BUS_DRIVER`** (like Laravel's `QUEUE_CONNECTION=sync|rabbitmq`):
  - `memory` (default): in-process, used by unit tests and CI.
  - `rabbitmq` (set in docker compose): topic exchange `paylink.events`, routing key = event type. Each subscribing module gets its own durable queue `paylink.<consumer>.<EventType>`, e.g. `paylink.notifications.PaymentCompleted`. Messages are persistent and acked after the handler succeeds.
- `publish()` has a 2-second timeout and **never throws**: a broker outage is logged, not turned into a failed payment.

## Consequences

**Positive**
- Hard case 5 holds by design: the SMS is sent from a queue consumer, retried 3 times, then marked `UNDELIVERED`, and the payment is unaffected.
- New reactions (an email channel, an audit consumer) subscribe without changing the payment code.
- Events published while the app restarts wait in durable queues.
- `/health` reports the broker, so an outage is visible (503) and the app reconnects automatically.

**Negative / risks (accepted)**
- **Lost events:** the payment commits in PostgreSQL first, then the event is published. If RabbitMQ is down at that moment, `publish()` times out, logs, and the event is lost. **Future work:** a transactional outbox table written in the same transaction and relayed to RabbitMQ.
- **Dropped messages:** a message whose handler throws is nacked without requeue (no infinite retry loop), and there is no dead-letter queue yet. Notifications never throws (it stores `UNDELIVERED` instead), so this mainly matters for future consumers.
- **At-least-once delivery:** after a crash between handling and ack, a message can be delivered twice, so consumers must be idempotent.
- One more container to run and monitor.

## How we verify it

- `test/hard-cases/hard-case-5-sms-provider-down.spec.ts`: publish on the real bus with the SMS provider failing → 3 attempts, `UNDELIVERED`, `publish()` resolves.
- `src/pkg/broker/rabbitmq-domain-event-bus.spec.ts`: routing by event type, one durable queue per consumer, ack/nack, publish never throws.
- Manual check in compose (16 Dec): an event published to `paylink.events` was consumed from `paylink.notifications.PaymentCompleted` and stored. Stopping RabbitMQ turned `/health` to 503, and the app reconnected when it came back.
