# Design Pattern Note: Adapter + Factory (`biller-integration`)

- **Owner:** Member 3 (Abdelsalam)
- **Pattern:** Adapter + Factory (config-driven registry)
- **Repository folders:**
  - `src/app/biller-integration/interface/biller-adapter.port.ts`
  - `src/app/biller-integration/adapter/{electroco,aquaco,topupnet}/`
  - `src/app/biller-integration/factory/biller-adapter.factory.ts`

---

## 1. The Problem

PayLink integrates with utility providers that speak completely different protocols, payload schemas, timing semantics, and error conventions:

- **ElectroCo (Electricity):** fast synchronous REST JSON (and later API v2 with renamed fields, piaster integers, and HMAC signatures).
- **AquaCo (Water):** slower SOAP-style XML over HTTP (2–4 s) with XML `<soap:Fault>` codes and overpayment rejection.
- **TopUpNet (Mobile top-up):** asynchronous REST JSON returning `202 Accepted` followed later by a webhook callback.

Without Adapter and Factory, adding a new biller (Hard Case 8 / NFR-4) or upgrading ElectroCo to API v2 forces editing shared service classes, violates the Open/Closed Principle, and leaks raw XML or biller-specific error codes (`AQUA_ERR_OVERPAYMENT`, `METER_DISCONNECTED`) into Payment Processing and Notifications.

---

## 2. Code Before (Git commit `f6de676`)

Before refactoring, `src/app/biller-integration/service/biller-client.service.ts` dispatched every biller through conditional `if/else` chains mixing REST JSON, SOAP XML string assembly, and error parsing inside one monolithic service:

```ts
// Excerpt from commit f6de676 (src/app/biller-integration/service/biller-client.service.ts)
async pay(paymentReference: string, input: BillInquiryInput, billAmount: Money): Promise<BillerPaymentResult> {
  if (input.billerCode === 'electroco') {
    const res = await this.httpClient.request({
      url: `${baseUrl}/v1/payments`,
      method: 'POST',
      body: JSON.stringify({
        reference: paymentReference,
        meterNumber: input.billIdentifier,
        amount: billAmount.toDecimalString(),
      }),
      timeoutMs,
    });
    // ...
  }

  if (input.billerCode === 'aquaco') {
    const xml = `<soap:Envelope ...><PayWaterBillRequest>...`;
    const res = await this.httpClient.request({ url: `${baseUrl}/soap/water`, method: 'POST', body: xml, timeoutMs });
    if (res.status >= 400 || res.body.includes('<soap:Fault>')) {
      return { status: 'FAILED', failureReason: 'AquaCo rejected payment' };
    }
    // ...
  }

  if (input.billerCode === 'topupnet') {
    // ...
  }
}
```

---

## 3. AI Refactoring Prompt & Answer Summary

**Structured Prompt:**
> **Role:** Senior NestJS architect.
> **Context:** Refactor `BillerClientService` (`if/else` over `electroco`, `aquaco`, `topupnet`) into the Adapter + Factory patterns inside `src/app/biller-integration/` implementing `BillerAdapter` and `BillerAdapterFactoryPort` with per-biller timeout, bulkhead concurrency limit, and circuit breaker.
> **Constraints:** All biller-specific DTOs, XML, error codes, and signing MUST stay strictly inside `src/app/biller-integration/adapter/<biller>/`. `Money` uses exact decimals (`src/lib/utils/money.ts`). Upgrading ElectroCo to v2 later must touch ONLY `adapter/electroco/`. No circular dependencies with `payment-processing`.
> **Output:** Adapter classes, config-driven factory, resilience wrapper, and unit tests.

**Summary of AI Answer:**
The AI produced three adapter classes (`ElectroCoV1Adapter`, `AquaCoAdapter`, `TopUpNetAdapter`), a `BillerAdapterFactory` with a `switch (billerCode)` statement instantiating `ElectroCoV1Adapter` directly, and a circuit breaker wrapping every `HttpClient` call.

---

## 4. Critique of the AI Answer (What Was Wrong / Risky & Fixed)

1. **Rejected hardcoded `switch` in `BillerAdapterFactory`:** The AI instantiated `ElectroCoV1Adapter` inside a `switch (billerCode)` in `factory/biller-adapter.factory.ts`. That created two defects:
   - Adding a new biller (Hard Case 8) would require editing `BillerAdapterFactory`.
   - Upgrading ElectroCo to v2 would require modifying `factory/biller-adapter.factory.ts`, violating the ElectroCo v2 isolation requirement (only `adapter/electroco/` may change).
   - **Fix:** Refactored `BillerAdapterFactory` into a pure registry (`Map<string, BillerAdapter>`) injected via `BILLER_ADAPTER_REGISTRY` with dynamic `registerAdapter()`, and added an `ElectroCoAdapter` facade inside `adapter/electroco/` that delegates to `v1` or `v2` based on configuration.
2. **Fixed circuit breaker tripping on business refusals:** The AI counted HTTP `400`/`422` responses (such as AquaCo's `AQUA_ERR_OVERPAYMENT`) as circuit breaker failures, which would falsely trip AquaCo's breaker during normal user errors.
   - **Fix:** Separated transient infrastructure failures (`HttpTimeoutError`, HTTP `5xx`, network errors) from business refusals (`4xx` `DomainError`), ensuring only upstream outages open the breaker.
3. **Fixed leaked raw error codes and missing XML escaping:** The AI interpolated `input.billIdentifier` directly into SOAP XML without escaping (`<`, `&`, `>`) and returned raw `AQUA_ERR_OVERPAYMENT` strings to callers.
   - **Fix:** Added `escapeXml`/`unescapeXml` inside `adapter/aquaco/` and translated every provider fault code into plain-language PayLink failure reasons.

---

## 5. Final Code Structure

- **`BillerAdapter` port:** `src/app/biller-integration/interface/biller-adapter.port.ts` (`inquire`, `pay`, `queryStatus`)
- **Adapters:**
  - `src/app/biller-integration/adapter/electroco/electroco.adapter.ts` + `v1/electroco-v1.adapter.ts`
  - `src/app/biller-integration/adapter/aquaco/aquaco.adapter.ts`
  - `src/app/biller-integration/adapter/topupnet/topupnet.adapter.ts`
- **Factory:** `src/app/biller-integration/factory/biller-adapter.factory.ts` (`BillerAdapterFactory` implementing `BillerAdapterFactoryPort`)
- **Resilience:** `src/app/biller-integration/service/resilience.service.ts` (isolated per-biller bulkhead + circuit breaker + 10s timeout)
- **Verification:** `biller-adapter.factory.spec.ts`, `resilience.service.spec.ts`, per-adapter specs, and `test/hard-cases/hard-case-3-aquaco-refusal.spec.ts` & `hard-case-8-add-new-biller.spec.ts`.
