# Design Pattern Note: Observer (`notifications` + domain event bus)

- **Owner:** Member 4 (Alaa)
- **Pattern:** Observer (publish/subscribe through a `DomainEventBus` port)
- **Repository folders:**
  - `src/lib/event/` (`domain-events.ts`, `domain-event-bus.port.ts`, `in-memory-domain-event-bus.ts`, `event-bus.module.ts`)
  - `src/app/notifications/observer/` (one observer per payment event)
  - `src/pkg/broker/` (`rabbitmq-domain-event-bus.ts`: the same subject over RabbitMQ)

---

## 1. The Problem

When a payment ends as Completed, Failed or Unknown, the customer must get an SMS (brief section 2.2, step 8). The obvious design is for Payment Processing to call the notification service directly. That creates three problems:

- **Coupling in the wrong direction:** Payment Processing would depend on Notifications. Every new reaction to a payment (audit trail, reconciliation, a push or email channel) would mean editing the payment code.
- **Failures leak into payments:** a slow or broken SMS provider would slow down or break the payment request. Hard case 5 says the opposite: "SMS provider down at completion → payment completes; SMS retried then marked undelivered".
- **No path to the broker:** the brief requires Notifications and Reconciliation to be evolved over a message broker. A direct method call cannot be moved onto RabbitMQ without rewriting both sides.

What we need: payment *announces* what happened, and any interested module *reacts*, without either side knowing about the other.

---

## 2. Code Before (Git commit `e33af3e`)

The first, deliberately simple version had a single `NotificationService.handle(event)` that received every event and chose the message with a `switch` on the event type. Payment Processing would have had to inject this service and call it directly:

```ts
// Excerpt from commit e33af3e (src/app/notifications/service/notification.service.ts)
async handle(event: DomainEvent): Promise<void> {
  if (event.type === 'SettlementUploaded') {
    return;                                   // notifications must know which events to ignore
  }
  // ...look up contact, save PENDING row, send with 3 retries, mark SENT / UNDELIVERED...
}

private buildMessage(event: Exclude<DomainEvent, { type: 'SettlementUploaded' }>, locale: 'en' | 'ar'): string {
  switch (event.type) {                       // every new event type means editing this switch
    case 'PaymentCompleted':
      return paymentCompletedTemplate(event, locale);
    case 'PaymentFailed':
      return paymentFailedTemplate(event, locale);
    case 'PaymentUnknown':
      return paymentUnknownTemplate(event, locale);
  }
}
```

The module also exported `NotificationService`, which is what would have let other modules call it directly.

---

## 3. AI Refactoring Prompt & Answer Summary

**Structured Prompt (ChatGPT):**
> **Role:** Software architect refactoring a NestJS module.
> **Context:** `notification.service.ts` (switch on `event.type`), `domain-event-bus.port.ts`, `domain-events.ts`. The service would have to be called directly by the payment code, so payment would depend on notifications.
> **Task:** Refactor to the Observer pattern: an `InMemoryDomainEventBus` in `src/lib/event/` implementing `DomainEventBus`, registered globally under `DI_TOKENS.DOMAIN_EVENT_BUS`; one observer class per event in `src/app/notifications/observer/`, subscribing in `onModuleInit`; remove the switch. The in-memory bus will later be replaced by RabbitMQ without changing the observers.
> **Constraints:** Keep behaviour and existing tests green; one failing handler must not stop other handlers or make `publish()` throw; `publish()` must not wait for a slow SMS provider; no new libraries.
> **Output:** Files by path, updated tests, a test proving a failing handler doesn't affect others, and a short explanation.

**Summary of AI Answer:**
The AI produced a global `EventBusModule` providing `InMemoryDomainEventBus` (handlers kept in a `Map<eventName, Set<handler>>`, each run "fire-and-forget" with errors logged), three observers (`PaymentCompletedObserver`, `PaymentFailedObserver`, `PaymentUnknownObserver`) that subscribe in `onModuleInit` and pass their own template to `NotificationService.handle(event, template)`, so the switch disappeared. It also produced bus and observer unit tests.

---

## 4. Critique of the AI Answer (What Was Wrong / Risky & Fixed)

1. **Fixed: it re-added `exports: [NotificationService]`.** We had removed this export on purpose. Exporting the service lets other modules inject it and call it directly, which is exactly the coupling the Observer pattern is meant to remove. **Fix:** removed the export, so the only way to trigger a notification is to publish an event.
2. **Fixed: a test that could never fail.** "should not execute handlers for different event types" asserted `expect(handler).not.toHaveBeenCalled()` immediately after `publish()`. Because the bus runs handlers asynchronously, the assertion ran *before* any handler could have been called, so the test passed even if routing were wrong. **Fix:** let pending handlers run (`await new Promise((r) => setImmediate(r))`) before asserting.
3. **Accepted risk, documented: events can be lost.** Fire-and-forget means `publish()` returns before handlers finish, which is what we want (a slow SMS never blocks a payment). But with the in-memory bus, an event is lost if the process crashes before the handler runs. We accepted this for the first version, and it is the reason for the next step: the RabbitMQ implementation (durable queues, persistent messages). Losing an event when RabbitMQ is down *after* the database commit is still possible; the outbox pattern is noted as future work in ADR 2.
4. **Missing: no test of the real path.** The AI only unit-tested pieces with mocks. **Fix:** we added `test/hard-cases/hard-case-5-sms-provider-down.spec.ts`, which publishes `PaymentCompleted` on the *real* bus and checks that the *real* observer and service retry the failing SMS 3 times and store `UNDELIVERED`, while `publish()` resolves normally.

**What the AI got right:** the global module (other modules inject the bus without importing it), one observer per event, error isolation between handlers, and moving template selection into the observers instead of a switch.

---

## 5. Final Code Structure

- **Subject (port):** `src/lib/event/domain-event-bus.port.ts`: `publish(event)` and `subscribe(eventName, handler, consumerName)`
- **Events:** `src/lib/event/domain-events.ts`: `PaymentCompleted`, `PaymentFailed`, `PaymentUnknown`, `SettlementUploaded`
- **Concrete subjects (chosen by `EVENT_BUS_DRIVER`):**
  - `src/lib/event/in-memory-domain-event-bus.ts` (`memory`, default; unit tests and CI)
  - `src/pkg/broker/rabbitmq-domain-event-bus.ts` (`rabbitmq`, used in docker compose: topic exchange `paylink.events`, one durable queue per consumer and event, e.g. `paylink.notifications.PaymentCompleted`)
  - `src/lib/event/event-bus.module.ts`: global module that picks the implementation
- **Observers:** `src/app/notifications/observer/payment-{completed,failed,unknown}.observer.ts`
- **Receiver logic:** `src/app/notifications/service/notification.service.ts` (contact lookup, 3 attempts, `SENT` / `UNDELIVERED`)

Final observer (each event has one like this):

```ts
@Injectable()
export class PaymentCompletedObserver implements OnModuleInit {
  constructor(
    @Inject(DI_TOKENS.DOMAIN_EVENT_BUS) private readonly eventBus: DomainEventBus,
    private readonly notificationService: NotificationService,
  ) {}

  onModuleInit(): void {
    this.eventBus.subscribe<PaymentCompletedEvent>(
      'PaymentCompleted',
      (event) => this.notificationService.handle(event, paymentCompletedTemplate),
      NOTIFICATIONS_CONSUMER, // 'notifications': names the durable RabbitMQ queue
    );
  }
}
```

Publishing side (Payment Processing) only needs the port: `await this.eventBus.publish({ type: 'PaymentCompleted', ... })`. It never imports anything from Notifications, and `publish()` never throws.

**How the pattern paid off:** replacing the in-memory bus with RabbitMQ needed **no change to the notification logic**. The only change to the observers was one added argument, the consumer name. RabbitMQ needs it to give each subscribing module its own durable queue, and we added it to the port when the AI's first broker version used random queue names (which would create new queues on every restart).

- **Verification:**
  - `src/lib/event/in-memory-domain-event-bus.spec.ts`: handler isolation, non-blocking publish, routing by event type
  - `src/app/notifications/observer/payment-completed.observer.spec.ts`: subscribes on init, delegates with the right template
  - `src/pkg/broker/rabbitmq-domain-event-bus.spec.ts`: routing key, durable queue per consumer, ack/nack, publish never throws
  - `test/hard-cases/hard-case-5-sms-provider-down.spec.ts`: hard case 5 end to end through the real bus
  - Manual check in docker compose: an event published to `paylink.events` was consumed from `paylink.notifications.PaymentCompleted` and stored by Notifications; stopping RabbitMQ turned `/health` to 503 and the app reconnected on restart.
