# PayLink Backend Requirements and User Stories

## Problem summary

Customers need one dependable way to use wallet funds to pay bills from multiple external providers. PayLink must show the bill and its fee before payment, protect wallet funds while a provider processes a request, and keep an auditable ledger so that retries, delayed responses, and failures do not cause duplicate or unexplained balance changes. The requirements cover utility payments and mobile top-ups, including providers with different message formats and response timing.

## Stakeholders

- **Customers:** register, manage wallet funds, inspect activity, inquire about bills, and make payments.
- **Agents:** receive cash top-ups and confirm when cash has been collected.
- **Billers:** provide bill inquiries and payment outcomes through their respective integrations.
- **Admins:** maintain biller and service configuration.
- **Support employees:** help investigate customer questions about payments and wallet activity.
- **Regulators:** oversee applicable financial and consumer-protection obligations.
- **PayLink management:** owns product policy, operational rules, and business outcomes.

## Scope and terminology

- **Available balance** is wallet money available to spend; **held balance** is money reserved for a payment awaiting a definitive outcome.
- Wallet balances are derived from immutable ledger entries and use exact decimal arithmetic; balances are not overwritten.
- Payment states in scope are Initiated, FundsHeld, SentToBiller, Completed, Failed, Unknown, Rejected, and Refunded.
- Business limits, fees, timeouts, and retry intervals are configurable. Initial supplied values are 5,000 EGP per day for basic customers, 30,000 EGP per day for verified customers, 5–10,000 EGP per payment, a 10-second biller timeout, and Unknown status queries after 1, 5, and 15 minutes.

## User stories

**US-1** (covers FR-1) | Priority: Must  
As a customer, I want to register with a basic verification level, so that I can use a wallet within basic limits.

Acceptance criteria:
1. Given valid registration details, When I register, Then a customer account is created with the basic verification level.
2. Given required registration details are missing, When I register, Then no customer account is created and the request is rejected.

**US-2** (covers FR-2) | Priority: Should  
As a customer, I want my account upgraded to verified, so that I can use the higher daily limit.

Acceptance criteria:
1. Given my verification is approved, When my level is upgraded, Then my level is verified and my configured daily limit is 30,000 EGP rather than the basic 5,000 EGP.
2. Given verification is not approved, When an upgrade is attempted, Then my level remains basic and my 5,000 EGP daily limit remains applicable.

**US-3** (covers FR-3) | Priority: Must  
As a customer, I want to view my available balance and held balance, so that I know what I can spend and what is reserved.

Acceptance criteria:
1. Given my wallet has 120.50 EGP available and 30.25 EGP held, When I view its balance, Then both amounts are returned separately and exactly.
2. Given my wallet has no held funds, When I view its balance, Then held balance is returned as 0.00 EGP, not omitted or combined with available balance.

**US-4** (covers FR-3) | Priority: Must  
As a customer, I want to view my transaction history, so that I can review wallet activity.

Acceptance criteria:
1. Given my wallet has recorded top-ups and bill payments, When I request transaction history, Then the recorded transactions and their exact EGP amounts are returned.
2. Given I have no transactions, When I request transaction history, Then an empty history is returned without an error.

**US-5** (covers FR-4) | Priority: Must  
As a customer, I want to top up my wallet using a simulated card, so that I can add funds for bill payments.

Acceptance criteria:
1. Given a valid simulated card top-up of 100.25 EGP, When it succeeds, Then 100.25 EGP is added to available balance and the wallet change is recorded.
2. Given the simulated card top-up fails, When it is processed, Then available balance is unchanged and no successful top-up is recorded.

**US-6** (covers FR-4) | Priority: Must  
As a customer, I want to top up my wallet with agent cash, so that I can add funds without a card.

Acceptance criteria:
1. Given an agent-cash top-up of 200.00 EGP is recorded as successful, When it is applied to my wallet, Then available balance increases by exactly 200.00 EGP.
2. Given an agent-cash top-up is rejected or not completed, When it is processed, Then available balance does not increase.

**US-7** (covers FR-5) | Priority: Must  
As the system, I want every wallet balance change represented by ledger entries, so that balances are derived from an auditable record rather than overwritten.

Acceptance criteria:
1. Given a wallet change of 10.25 EGP, When it is committed, Then an immutable ledger entry records the change and available balance and held balance are computed from ledger entries using exact decimal arithmetic.
2. Given a ledger entry already exists, When a later balance change occurs, Then the existing entry is not overwritten; if the new entry cannot be recorded, the balance change is not applied.

**US-8** (covers FR-6) | Priority: Must  
As an admin, I want to add and edit billers and their services, so that the catalog reflects configured providers and offerings.

Acceptance criteria:
1. Given valid biller or service details, When I add them, Then the new configuration is saved and can be retrieved.
2. Given a biller or service does not exist, When I try to edit it, Then the request is rejected and no configuration is created or changed.

**US-9** (covers FR-6) | Priority: Must  
As an admin, I want to disable a biller or service, so that it is no longer available for new customer use.

Acceptance criteria:
1. Given an enabled biller or service, When I disable it, Then its configuration is retained and its status becomes disabled.
2. Given a biller or service is already disabled, When I disable it again, Then it remains disabled and no duplicate configuration is created.

**US-10** (covers FR-7) | Priority: Must  
As a customer, I want to see billers, services, and each service's required input fields, so that I can provide the information needed for an inquiry.

Acceptance criteria:
1. Given billers and services are configured, When I request the catalog, Then each returned service includes its required input fields.
2. Given no billers or services are configured, When I request the catalog, Then an empty catalog is returned without an error.

**US-11** (covers FR-8) | Priority: Must  
As a customer, I want to inquire about a bill and see its amount, fee, and total before paying, so that I can decide whether to proceed.

Acceptance criteria:
1. Given valid biller input, When the inquiry succeeds, Then bill amount, fee, and total are returned as exact decimal EGP values before payment.
2. Given the biller rejects the inquiry or does not provide an amount, When I inquire, Then no payable total is presented as a successful result.

**US-12** (covers FR-9) | Priority: Must  
As a customer, I want to pay an inquired bill from my wallet, so that I can settle it using available balance.

Acceptance criteria:
1. Given an eligible bill and sufficient available balance, When I submit payment, Then the system applies the configured limits and starts payment using exact decimal EGP amounts; single-payment limits default to 5–10,000 EGP and daily limits to 5,000 EGP basic or 30,000 EGP verified.
2. Given the payment is below 5 EGP, above the configured single-payment maximum, over my configured daily limit, or exceeds available balance, When I submit it, Then payment is not sent to the biller.

**US-13** (covers FR-10) | Priority: Must  
As a customer, I want a repeated request with the same idempotency key to return the original result, so that a retry does not create a second effect.

Acceptance criteria:
1. Given a request with an idempotency key has completed, When the same request is submitted again with that key, Then the original result is returned and no second payment or ledger effect is created.
2. Given a request is retried with its original key, When the first attempt is still processing, Then a second payment is not created.

**US-14** (covers FR-11) | Priority: Must  
As the system, I want each payment to follow only its permitted lifecycle transitions, so that payment status remains valid and traceable.

Acceptance criteria:
1. Given a payment is Initiated, When a hold is successfully recorded and the biller request is sent, Then it transitions in order through FundsHeld and SentToBiller; a definitive result may move it to Completed, Failed, or Rejected, and a timeout may move it to Unknown.
2. Given a payment is in Unknown, When a later callback or status query provides a definitive result, Then it may transition to Completed, Failed, or Rejected; only a Completed payment may transition to Refunded, and only through an explicit refund action. Any other transition is rejected without changing state or balance.

**US-15** (covers FR-12) | Priority: Must  
As the system, I want to hold funds before calling a biller and release them when payment fails, so that wallet funds are not spent twice or stranded after a definitive failure.

Acceptance criteria:
1. Given sufficient available balance, When payment proceeds, Then the exact payment amount moves from available balance to held balance before any biller call.
2. Given the biller definitively fails the payment, When failure is recorded, Then the hold is released to available balance; if a hold cannot be recorded, the biller is not called.

**US-16** (covers FR-13) | Priority: Must  
As the system, I want timed-out payments marked Unknown and re-queried, so that an uncertain biller result is resolved without an unsafe automatic refund.

Acceptance criteria:
1. Given no definitive biller response arrives within the configured 10-second timeout, When the timeout expires, Then the payment becomes Unknown and remains held rather than being automatically refunded.
2. Given a payment is Unknown, When retry queries are scheduled, Then status is re-queried at 1, 5, and 15 minutes using configurable intervals; no automatic refund occurs while its result remains Unknown.

**US-17** (covers FR-14) | Priority: Must  
As the system, I want to process TopUpNet's asynchronous callback and ignore duplicate callbacks, so that an accepted top-up reaches one final effect.

Acceptance criteria:
1. Given TopUpNet has accepted a request and later sends a callback, When the callback reports a definitive outcome, Then the corresponding payment is updated according to the permitted lifecycle and its held funds are handled accordingly.
2. Given the same callback is received more than once, When a duplicate arrives, Then it causes no additional state transition, ledger entry, or balance change.

## Questions and ambiguities

The decisions below are the working baseline used to make this draft testable. The team should confirm them before treating them as approved policy; unknown decisions are explicitly marked open.

1. **Verification process — open:** Who approves verified status and what evidence is required? **Working decision:** only an approved verification result changes a customer from basic to verified; evidence collection and the approval workflow are not defined by this requirements scope.
2. **Business-rule configuration — decided for scope:** Who configures limits, fees, timeouts, and retry intervals? **Working decision:** these values are external configuration, not hard-coded; supplied values are initial defaults. No configuration UI is required by these stories.
3. **Daily-limit period and scope — working decision:** Use a calendar day in Egypt local time and count bill-payment wallet debits only; top-ups do not consume the bill-payment limit. Team confirmation is needed if the brief defines another period or scope.
4. **Limit amount basis — working decision:** Apply single-payment and daily limits to the total amount debited from available balance, including fee, because that is the customer's wallet spend.
5. **Fee calculation — open:** The fee formula, rounding rule, and revenue allocation were not supplied. **Working decision:** fee rules must be configurable and the inquiry displays bill amount, fee, and their sum; no fee rate or allocation is assumed here. Use exact decimal arithmetic and EGP two-decimal display.
6. **AquaCo amount constraint — working decision:** Send AquaCo no more than the inquired bill amount; collect any configured fee separately from the wallet so the biller request does not exceed the bill amount.
7. **Payment-state transitions — working decision:** Permit Initiated → FundsHeld → SentToBiller; SentToBiller → Completed, Failed, Rejected, or Unknown; Unknown → Completed, Failed, or Rejected only after a definitive callback/query result; and Completed → Refunded only through an explicit refund action. Failed, Rejected, and Refunded are terminal. Reject all other transitions. Unknown is never refunded automatically. **Open:** The brief does not define the refund authorization/trigger, so no refund feature is implied by this transition allowance.
8. **Unknown query behavior — working decision:** Query after 1, 5, and 15 minutes; if no definitive result is obtained, retain Unknown and the hold. Do not automatically submit a second biller payment or refund the hold.
9. **Timeout boundary and late responses — working decision:** At 10 seconds without a definitive response, mark the payment Unknown. A later definitive callback/query may resolve Unknown through the allowed transition map; it must not create another payment.
10. **TopUpNet callbacks — partially open:** Correlate each callback to its original payment and make duplicate delivery have no additional effect; conflicting terminal outcomes are rejected for investigation. **Open:** Callback authentication and ordering guarantees must be specified before production integration; this draft does not choose a mechanism.
11. **Agent-cash top-up — working decision:** Credit available balance only after an agent records a successful cash-collection confirmation; rejected or unconfirmed cash does not change the wallet.
12. **Idempotency — working decision:** Scope keys to a customer and operation. A retry with the same key and same request returns the original result; reuse of that key with different request data is rejected. **Open:** Retention duration is not specified; retain the key for at least the lifetime of the associated payment and while it can be retried.
13. **Inquiry freshness — working decision:** Payment must use a successful bill inquiry for the same bill reference and amount; if the biller supplies an expiry, it must still be valid. **Open:** No common expiry duration is specified, so no fixed duration is invented.
