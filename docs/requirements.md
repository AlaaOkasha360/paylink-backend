# PayLink Backend Requirements and User Stories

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
1. Given a payment is Initiated, When funds are held and the biller request is sent, Then its lifecycle advances through FundsHeld and SentToBiller using only permitted transitions.
2. Given a requested transition is not permitted by the lifecycle definition, When it is attempted, Then the transition is rejected, the current state is unchanged, and no balance change is made.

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

Suggested defaults below are recommendations for approval, not additional requirements.

1. **Verification process:** Who approves verified status and what evidence is required? **Suggested default:** keep the approval mechanism out of scope until specified; only an approved verification result changes the level.
2. **Business-rule configuration:** Who can configure limits, fees, timeouts, and retry intervals, and how are changes deployed? **Suggested default:** load values from external configuration, using the supplied limits, 10-second timeout, and 1/5/15-minute intervals as initial values; do not add an admin UI without approval.
3. **Daily-limit period and scope:** Is the limit calendar-day or rolling, which timezone applies, and do top-ups count? **Suggested default:** calendar day in Egypt time; count bill-payment amounts only.
4. **Limit amount basis:** Do single and daily limits apply to bill amount or wallet debit including fee? **Suggested default:** apply them to the total EGP debit from available balance, subject to confirmation.
5. **Fee calculation:** How is the fee calculated, rounded, and allocated between biller and platform? **Suggested default:** use a separately configured fee rule and decimal precision; display total as bill amount plus fee, and do not hard-code a fee rate.
6. **AquaCo amount constraint:** AquaCo rejects payments above the bill amount; should the biller receive only bill amount while the fee is charged separately, or does the rejection compare against total? **Suggested default:** send the bill amount to AquaCo and charge the fee separately from the wallet.
7. **Payment-state transition map:** The states are listed, but exact edges and the meaning of Rejected and Refunded are unspecified. **Suggested default:** approve an explicit transition table before implementation; allow Unknown to resolve only from a definitive status result, never refund Unknown automatically, and allow Refunded only after a definitive successful payment and a separately authorized refund action.
8. **Unknown query behavior:** What happens if a query is still pending or all three queries return no definitive result? **Suggested default:** retain Unknown and the hold; never resubmit the biller payment automatically.
9. **Timeout boundary and late responses:** Is a response received exactly at 10 seconds late, and how should a late response be reconciled? **Suggested default:** use a single documented timeout boundary and accept a late definitive response only if it is valid under the transition map.
10. **TopUpNet callback handling:** How are callbacks authenticated, correlated, ordered, and handled when duplicated callbacks disagree? **Suggested default:** correlate to the original payment, process one valid definitive outcome, and reject conflicting terminal outcomes; specify callback authentication before production use.
11. **Agent-cash top-up:** Who records the cash receipt and what confirms the cash was collected? **Suggested default:** treat the agent-cash confirmation as an explicit successful top-up event; do not credit balance before that event.
12. **Idempotency scope and conflicts:** Is a key unique per customer, operation, or globally, how long is it retained, and what if the same key is reused with different request data? **Suggested default:** scope it to customer and operation; return the original result for the same payload and reject a different payload using the same key.
13. **Inquiry freshness:** How long is an inquiry valid, and must it be repeated before payment? **Suggested default:** require a fresh inquiry at payment time unless the biller provides a validity period.
