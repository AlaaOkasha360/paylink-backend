# PayLink Backend Requirements and User Stories

<<<<<<< HEAD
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
=======
## Problem Summary

In the Egyptian financial and consumer services ecosystem, bill payments for essential utilities (electricity, water, mobile telecom, and internet connectivity) have historically required in-person visits to utility offices or crowded collection outlets. This traditional process imposes heavy frictional costs on customers (extended queues, travel time, and cash-handling risks) and creates substantial operational burdens for utility billers (slow settlement cycles, manual reconciliation bottlenecks, and high collection administration costs).

PayLink is an enterprise-grade digital wallet and bill-payment backend designed to streamline utility and telecom payments across Egypt—providing an architectural paradigm similar to Fawry or Vodafone Cash. Through digital consumer applications and localized agent terminals situated in neighborhood retail shops, PayLink allows customers to inquire about real-time bill obligations, hold funds securely, execute multi-provider bill payments, and receive instantaneous payment confirmations.

The core engineering and business challenges addressed by PayLink include:
1. **Financial Correctness & Double-Entry Ledgering:** Holding customer money requires absolute accuracy. Direct balance overwrites are strictly disallowed; every transaction, hold, top-up, release, and fee deduction is recorded as an immutable ledger entry. The system guarantees zero double charges and zero negative balances even under heavy concurrency.
2. **Two-Phase Payment Lifecycle with Safe Hold Semantics:** Customer funds (bill amount plus applicable service fees) are moved from an available balance to an isolated held balance before interacting with external billers. If biller communication fails or times out, funds are safely handled—transferred to a final charge only upon definitive confirmation, or cleanly released back to the customer upon verified failure.
3. **Multi-Protocol Biller Integration:** PayLink integrates with heterogeneous provider APIs (fast REST/JSON for electricity, slower SOAP/XML for water, asynchronous callback-driven REST for mobile top-ups, and daily batch CSV files for internet). A decoupled adapter architecture ensures that biller-specific schemas, transport protocols, and error codes never leak into domain logic.
4. **Resilience, Fraud Prevention, and Concurrency Control:** PayLink enforces robust rate limiting (velocity rules blocking abuse after 5 payments within 60 seconds), tiered daily limits by verification level (5,000 EGP basic vs. 30,000 EGP verified), and circuit-breaker isolation so that an outage in one utility provider never disrupts payments to others.
5. **Transparency, Auditing, and Automated Nightly Reconciliation:** 100% of money movements and administrative updates generate immutable audit logs. Automated nightly reconciliation compares biller settlement files against internal payment records, surfacing discrepancies for operational review and resolving outstanding pending states.

---

## Stakeholders

The system serves and interacts with seven primary stakeholder groups:

1. **Customers:**
   - Everyday consumers in Egypt using the PayLink mobile application to manage digital wallets (available and held balances), perform real-time bill inquiries, pay utility and telecom bills, review transaction histories, and receive SMS/push confirmations.
   - Primary expectations: High reliability, instant payment confirmation, transparent and accurate fee calculations, responsive refund handling on failure, and complete protection against unauthorized debits or double charging.

2. **Retail Agents:**
   - Small shop owners and commercial kiosk operators running PayLink POS terminals. Agents serve cash-preferred or unbanked customers by collecting cash in-person and executing bill payments or wallet top-ups on behalf of customers.
   - Primary expectations: Fast transaction turnaround, seamless terminal interfaces, and automated, transparent crediting of agent commissions (40% of the service fee) directly to their agent wallets upon successful payment completion.

3. **Utility Billers (Service Providers):**
   - Public and private utility corporations and telecom operators (e.g., ElectroCo for electricity, AquaCo for water, TopUpNet for mobile top-up, NetCo for internet).
   - Primary expectations: Timely receipt of payment collections, accurate customer account identification (meter numbers, subscriber IDs), adherence to specific validation constraints (e.g., overpayment rejections), and reliable daily settlement file exchanges.

4. **PayLink Management:**
   - Executive and business decision-makers responsible for platform growth, commercial relationships, profitability, and operational risk.
   - Primary expectations: Real-time operational visibility into daily transaction volumes, aggregate service fees earned, commission payouts, biller failure rates, and the agility to configure promotional fee waivers or adjust fee tiers without software redeployment.

5. **Customer Support and Operations Employees:**
   - Back-office operational staff tasked with customer service, discrepancy resolution, and operational integrity.
   - Primary expectations: Comprehensive tooling to search payments by unique reference, view end-to-end transaction histories and state transitions, execute temporary account blocks/unblocks in response to fraud alerts, manage manual refund requests for completed payments, and process nightly settlement file reconciliations.

6. **Financial Regulators and Compliance Authorities:**
   - Statutory oversight bodies (such as the Central Bank of Egypt and the National Telecommunications Regulatory Authority) governing digital wallets, electronic funds transfers, and consumer financial protection.
   - Primary expectations: Strict KYC tier enforcement (basic vs. verified daily limits), robust anti-fraud controls (velocity thresholds), complete segregation of funds, exact decimal currency precision, and an immutable audit trail for all monetary movements and administrative actions.

7. **DevOps & Platform Engineering Team:**
   - Engineers responsible for platform infrastructure, reliability, continuous integration, deployment, and system maintenance.
   - Primary expectations: Clean modular monolith architecture, containerized execution via Docker Compose, automated CI/CD pipelines enforcing high test coverage (>=70% domain logic), zero-downtime biller additions via modular adapters, and high throughput (100 payments/second).

---
>>>>>>> e4959c86d47004b8ef2845cca9ae7deea4281a94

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

**US-18** (covers FR-15) | Priority: Must  
As a customer, I want to pay electricity, water and mobile top-up bills through ElectroCo, AquaCo and TopUpNet, so that I can use one wallet for billers with different formats.

Acceptance criteria:
1. Given ElectroCo (REST JSON), AquaCo (SOAP-style XML) and TopUpNet (asynchronous REST JSON) are configured, When I inquire about and pay a bill for each, Then each request goes through that biller's own adapter and I receive the same customer-facing result structure for all three.
2. Given AquaCo answers with its own error code, When the payment is processed, Then the code is translated into a common failure reason and the payment becomes Failed, with the biller-specific format not exposed to other modules.

**US-19** (covers FR-15) | Priority: Must  
As PayLink management, I want a new biller to be added by only adding an integration and configuration, so that existing modules stay unchanged.

Acceptance criteria:
1. Given a new biller adapter and its configuration are added, When the application starts, Then the biller appears in the catalog and can process inquiries and payments, and no file in Accounts and Wallet, Payment Processing, Fees and Commissions or Notifications has changed.
2. Given a biller has no adapter or configuration, When a customer requests it, Then the request is rejected as unknown biller and no payment is created.

**US-20** (covers FR-16) | Priority: Must  
As a customer, I want to see the correct fee for each biller type, so that the total I pay follows the published fee rules.

Acceptance criteria:
1. Given an ElectroCo or AquaCo bill of 350.00 EGP, When the fee is calculated, Then the fee is 2.50 EGP and the total is 352.50 EGP.
2. Given a mobile top-up of 100.00 EGP, Then the fee is 1.50 EGP (1.5%); given 50.00 EGP, Then the fee is 1.00 EGP because 0.75 EGP is below the 1.00 EGP minimum.
3. Given an internet bill of 200.00 EGP, Then the fee is 2.00 EGP; given 200.01 EGP, Then the fee is 4.00 EGP. All fee values and thresholds come from configuration.

**US-21** (covers FR-16) | Priority: Must  
As PayLink management, I want a promotion period with zero fee for one chosen biller, so that campaigns can run without code changes.

Acceptance criteria:
1. Given a promotion for one biller with a configured start and end date, When a customer inquires or pays for that biller inside the period, Then the fee is 0.00 EGP and the total equals the bill amount.
2. Given the date is outside the period, or the biller is not the promoted one, When the fee is calculated, Then the normal fee rule applies.

**US-22** (covers FR-17) | Priority: Should  
As an agent, I want to pay a bill on behalf of a customer and earn commission, so that I am paid for serving customers at my terminal.

Acceptance criteria:
1. Given an agent pays a 350.00 EGP electricity bill with a 2.50 EGP fee, When the payment becomes Completed, Then the agent's wallet is credited 1.00 EGP (40% of the fee) through a ledger entry, and the payment records the agent.
2. Given the payment becomes Failed, Rejected or stays Unknown, When the outcome is recorded, Then no commission is credited.
3. Given the fee is 0.00 EGP because of a promotion, When the payment completes, Then the commission is 0.00 EGP.

**US-23** (covers FR-18) | Priority: Must  
As a customer, I want to be told clearly why a payment was rejected for limits, so that I can fix the problem.

Acceptance criteria:
1. Given a payment above the configured single-payment maximum (for example 10,000.01 EGP) or below 5.00 EGP, When I submit it, Then the payment is Rejected with reason `SINGLE_PAYMENT_ABOVE_MAXIMUM` or `SINGLE_PAYMENT_BELOW_MINIMUM`, no hold is made and the biller is not called.
2. Given a basic customer has already paid 4,900.00 EGP today, When they submit a payment with a total of 150.00 EGP, Then it is Rejected with reason `DAILY_LIMIT_EXCEEDED`; the same payment from a verified customer is accepted within 30,000 EGP.
3. Given payments of exactly 5.00 EGP and exactly 10,000.00 EGP within the daily limit and balance, When submitted, Then both are accepted (boundaries are inclusive).

**US-24** (covers FR-9, FR-12, FR-18) | Priority: Must  
As the system, I want simultaneous payments from one wallet to be handled safely, so that the balance never goes negative.

Acceptance criteria:
1. Given a wallet with 400.00 EGP available and two payments of 352.50 EGP submitted at the same moment, When both are processed, Then exactly one reaches FundsHeld and the other is Rejected with reason `INSUFFICIENT_FUNDS`.
2. Given any number of concurrent payments on one wallet, When all finish, Then available balance is never negative, available plus held equals the sum of ledger entries, and no payment is charged twice.

**US-25** (covers FR-19) | Priority: Should  
As the system, I want an account blocked after too many payments in a short time, so that abuse and fraud are limited.

Acceptance criteria:
1. Given an account has made 5 payments in the last 60 seconds, When it submits a 6th within that window, Then the 6th is rejected with reason `VELOCITY_EXCEEDED` and the account is blocked for 10 minutes.
2. Given the 10-minute block is active, When a new payment is submitted, Then it is rejected with reason `ACCOUNT_BLOCKED` and no hold is made; after the block expires, payments are accepted again.

**US-26** (covers FR-20) | Priority: Must  
As a support employee, I want to search a payment by reference and see its full history, so that I can investigate customer complaints.

Acceptance criteria:
1. Given a payment exists, When I search by its reference, Then I see its amount, fee, status and a chronological history of state transitions, ledger entries, biller calls and notifications.
2. Given the reference does not exist, When I search, Then a not-found result is returned without exposing any other payment; a user without the support role is rejected.

**US-27** (covers FR-21) | Priority: Should  
As a support employee, I want to block and unblock an account, so that I can stop suspicious activity and restore service.

Acceptance criteria:
1. Given an active account, When I block it with a reason, Then its status is blocked, new payments are rejected with `ACCOUNT_BLOCKED`, payments already in progress continue, and an audit record is written.
2. Given a blocked account, When I unblock it with a reason, Then it can pay again, including when an automatic velocity block is still active, and an audit record is written.

**US-28** (covers FR-22) | Priority: Must  
As a customer, I want an SMS and a push message when my payment completes or fails, so that I know the result.

Acceptance criteria:
1. Given a payment becomes Completed, When it is recorded, Then I receive an SMS and a push message with the amount and payment reference.
2. Given AquaCo refuses a payment with an error code, When the payment becomes Failed and the hold is released, Then I receive an SMS with a clear plain-language reason and a push message.

**US-29** (covers FR-22) | Priority: Must  
As a customer, I want to be told when my payment is still being processed, so that I do not pay twice.

Acceptance criteria:
1. Given ElectroCo takes 12 seconds to answer, When the 10-second timeout expires, Then the payment becomes Unknown, my money stays held, and I am told the payment is being processed (not success and not failure).
2. Given the Unknown payment is later resolved, When it becomes Completed or Failed, Then I receive the final message as in US-28.

**US-30** (covers FR-23) | Priority: Should  
As the system, I want failed notifications retried and then marked undelivered, so that a provider outage does not affect payments.

Acceptance criteria:
1. Given the SMS provider is down when a payment completes, When sending fails, Then the payment stays Completed, the SMS is retried 3 times, and then it is marked undelivered.
2. Given a retry succeeds, When it is delivered, Then the notification is marked delivered and no further retries are made.

**US-31** (covers FR-24) | Priority: Should  
As an admin, I want to edit fee and limit values without redeploying, so that business rules can change quickly.

Acceptance criteria:
1. Given a valid change of the basic daily limit from 5,000.00 to 4,000.00 EGP, When I save it, Then new payments use 4,000.00 EGP without a redeploy, payments already in progress are not affected, and the old and new values are audited.
2. Given an invalid value (negative amount, minimum above maximum, or negative fee), When I save it, Then it is rejected and the existing configuration is unchanged.

**US-32** (covers FR-25) | Priority: Must  
As an auditor, I want every money movement and admin action recorded, so that actions can be traced.

Acceptance criteria:
1. Given any money movement (top-up, hold, hold release, final charge, fee income, commission, refund), When it is committed, Then an audit record stores who, when, why, amount and the payment reference.
2. Given an admin action (add, edit or disable a biller or service, change of fees or limits, block or unblock), When it is performed, Then an audit record stores who, when, why and the before and after values.
3. Given the audit record cannot be written for a money movement, When the movement is attempted, Then it is not applied.

**US-33** (covers FR-26) | Priority: Should  
As a support employee, I want to upload a biller's settlement file and get a daily reconciliation report, so that differences between PayLink and the biller are reviewed.

Acceptance criteria:
1. Given a valid settlement file for a date and biller, When it is uploaded, Then every row (payment reference, amount, status) is stored for reconciliation; a malformed file (missing columns or an invalid amount) is rejected as a whole with the list of errors, and uploading the same valid file twice creates no duplicate rows.
2. Given the settlement file lists a payment that PayLink has as Failed, When reconciliation runs, Then the difference is flagged in the report with both statuses for support review, and the payment status is not changed automatically.
3. Given PayLink has a payment as Unknown and the file confirms it, When reconciliation runs, Then the payment moves to Completed through the permitted transition, and the report notes it.
4. Given a Completed PayLink payment is missing from the file or has a different amount, When reconciliation runs, Then it is flagged as a difference.

**US-34** (covers FR-27) | Priority: Could  
As a customer, I want to request a refund of a completed payment that support approves, so that mistakes can be corrected.

Acceptance criteria:
1. Given I have a Completed payment, When I request a refund with a reason, Then a pending refund request is recorded and my balance does not change.
2. Given support approves the request, When it is processed, Then the exact approved amount is credited to my available balance through ledger entries with an audit record; if support rejects it, no balance changes.

**US-35** (covers FR-28) | Priority: Could  
As an admin, I want to view daily totals, so that I can monitor the business.

Acceptance criteria:
1. Given on one day there are 3 Completed payments with fees 2.50, 2.50 and 1.50 EGP (the two 2.50 EGP payments made by an agent) and 2 Failed AquaCo payments, When I request that day's totals, Then I see 3 payments, fees earned 6.50 EGP, commissions paid 2.00 EGP and 2 failures for AquaCo.
2. Given no payments on a day, When I request the totals, Then all counts and amounts are 0 and 0.00 EGP without an error.

**US-36** (covers FR-11, FR-12) | Priority: Must  
As the system, I want a Failed payment's held money returned to the wallet and the payment marked Refunded, so that money is not stranded after a definitive failure.

Acceptance criteria:
1. Given a payment is Failed with 352.50 EGP held, When the hold is released, Then 352.50 EGP moves from held balance to available balance through ledger entries, the payment moves from Failed to Refunded (final), and the customer is notified.
2. Given a payment is Unknown, SentToBiller or Completed, When a hold release is attempted, Then it is rejected, the state is unchanged and no balance changes.
3. Given a payment is already Refunded, When a hold release is attempted again, Then no second credit is made.

**US-37** (covers FR-13) | Priority: Must  
As the system, I want an Unknown payment resolved only by a definitive result, so that the customer is neither charged for a missing payment nor refunded for a paid one.

Acceptance criteria:
1. Given a payment is Unknown, When a re-query, callback or settlement file confirms it, Then it becomes Completed, the hold becomes a final charge, fee income is recorded and agent commission is recorded if an agent was involved.
2. Given a payment is Unknown, When the biller definitively refuses it or reconciliation finds no payment, Then it becomes Failed and the hold is then released as in US-36.
3. Given all three re-queries (1, 5 and 15 minutes) give no definitive result, When the last one ends, Then the payment stays Unknown and held, waits for reconciliation, and the biller payment is never resubmitted.

## Non-functional requirements

| ID | Category | Requirement | Measurement method | Priority |
|---|---|---|---|---|
| NFR-1 | Correctness | 0 double charges and 0 negative balances in the concurrency and duplicate tests. | Automated concurrency test (simultaneous payments on a wallet that covers only some of them) and duplicate test (same idempotency key repeated). They assert exactly 1 charge entry per key, no negative balance observed, and available plus held equal to the ledger sum. Run on every push in CI. | Must |
| NFR-2 | Performance | 100 payments per second sustained for 1 minute against the mock billers. | Load-test script (k6 or Locust) stored in the repo and run against docker compose; throughput and error count are attached as a CI artifact. | Must |
| NFR-3 | Resilience | A biller outage does not stop payments to other billers: 0 payments to other billers fail because of the outage. | Integration test with a mock biller forced to fail or time out while payments go to the other billers. | Must |
| NFR-4 | Modifiability | Adding a biller (and the ElectroCo v2 change) changes 0 files outside the Biller Integration module and configuration. | CI path-check script on the pull request using `git diff --name-only`; the result is listed in the final report. | Must |
| NFR-5 | Auditability | 100% of money movements have an audit record with who, when and why (0 ledger entries without an audit record). | Automated test plus an SQL consistency query after the test suite that counts ledger entries without an audit record (must be 0). | Must |
| NFR-6 | Testability | At least 70% line coverage on domain logic, and one automated test for each of the 8 hard cases. | Coverage tool in CI; the pipeline fails below 70%; the report lists each hard case with its test name. | Must |
| NFR-7 | Timeout behaviour | A payment with no biller answer within the 10-second timeout becomes Unknown, and is re-queried after 1, 5 and 15 minutes. | Integration test with the ElectroCo mock delayed by 12 seconds and a controllable test clock for the retry intervals. | Must |
| NFR-8 | Monetary precision | All money uses exact decimal types: 0 uses of floating point for money, amounts with 2 decimal places. | Static check or lint rule that fails on float or double in money code, plus unit tests such as 0.10 plus 0.20 equals 0.30. | Must |

## Questions and ambiguities

The decisions below are the working baseline used to make this draft testable. The team should confirm them before treating them as approved policy; unknown decisions are explicitly marked open.

<<<<<<< HEAD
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
=======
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
14. **Fee when a payment fails:** Is the fee charged on Failed or Refunded payments? **Suggested default:** the held amount includes the fee; fee income and commission are recorded only when a payment is Completed, and a failure releases the full held amount.
15. **Fee rounding:** How is 1.5% rounded (for example 33.33 EGP gives 0.49995)? **Suggested default:** round half up to 2 decimals, then apply the 1.00 EGP minimum.
16. **Internet tier boundary:** Is exactly 200.00 EGP in the low tier? **Suggested default:** yes, "up to 200" is inclusive, so 200.00 gives 2.00 and 200.01 gives 4.00; the tier is based on the bill amount.
17. **Promotion rules:** Can promotions overlap, and are the dates inclusive? **Suggested default:** at most one active promotion at a time, start and end dates inclusive in Egypt time, and the zero fee is already shown at inquiry.
18. **Commission calculation:** What is the base and rounding, and what if the fee is 0? **Suggested default:** 40% of the fee actually charged, rounded half up to 2 decimals, so 0.00 when the fee is 0.00.
19. **Agent paying on behalf:** Whose wallet is debited and does the customer authorize it? **Suggested default:** the customer's wallet is debited and the customer's limits apply; the agent only receives commission, and the agent identity is stored on the payment and audit record.
20. **Which payments count toward the daily limit (extends Q3):** **Suggested default:** count payments in FundsHeld, SentToBiller, Unknown and Completed; exclude Rejected, Failed and Refunded.
21. **Velocity rule details:** Is the window sliding or fixed, and do rejected attempts and idempotent replays count? **Suggested default:** sliding 60-second window; count payment submissions that reach the fraud checks, excluding idempotent replays; the 6th payment triggers the 10-minute block.
22. **Block semantics:** What can a blocked customer still do? **Suggested default:** they can log in, view balance and history and top up, but cannot start payments; automatic blocks expire after 10 minutes; support unblock overrides any block.
23. **Support search scope and roles:** What does "full history" include and who may see it? **Suggested default:** state transitions, ledger entries, biller requests and responses, and notifications for the payment; only users with the support role; sensitive data masked.
24. **Notification channels and content:** Which language, and what if there is no push device? **Suggested default:** SMS and push for completion and failure; email optional; templates in Arabic and English by customer preference; a missing push device is recorded as undelivered.
25. **Notification retry counting and timing:** Does "retried 3 times" mean 3 attempts or 1 plus 3? **Suggested default:** 1 initial attempt plus 3 retries (4 attempts), with a configurable delay between attempts.
26. **Audit log properties:** Is it immutable, and what is "why"? **Suggested default:** append-only; "why" is the payment reference or a mandatory reason text for admin and support actions; system actions use a named system actor.
27. **Settlement file format:** Which format and key are used? **Suggested default:** CSV with payment reference, amount and status, matched by PayLink's unique payment reference; the format is defined per biller adapter.
28. **Reconciliation actions:** Which differences exist and what is automatic? **Suggested default:** difference types are status mismatch, amount mismatch, missing in file and missing in PayLink; the report only flags them, except Unknown payments, which resolve through the permitted transitions in section 2.5.
29. **Refund of a Completed payment (conflict):** The brief says Completed is final and has no Completed to Refunded transition, but FR-27 asks for refunds of completed payments. **Suggested default:** FR-27 is Could; if built, model it as a separate refund request with its own status and reversing ledger entries, without changing the payment state, and decide fee and commission reversal with the product lead.
30. **Admin daily totals:** Which day and which statuses? **Suggested default:** calendar day in Egypt time; payments, fees and commissions count Completed payments only; failures count Failed payments per biller; Unknown is shown separately.
31. **Editing fee and limit values (extends Q2):** When do edits apply and who validates them? **Suggested default:** values stored in the database with an audit trail, applied to new inquiries and payments after saving, validated (non-negative, minimum not above maximum), and in-flight payments keep the values they started with.
32. **Biller outage detection:** When is a biller considered down? **Suggested default:** isolate each biller with its own timeout and concurrency limit (bulkhead) and a circuit breaker; an open breaker fails new inquiries for that biller quickly without touching other billers.
33. **Performance test profile:** Which mix and hardware? **Suggested default:** primary profile on the ElectroCo mock (under 1 second), secondary mixed profile; note that AquaCo at 2 to 4 seconds needs 200 to 400 in-flight requests at 100 payments per second, so biller calls must be non-blocking or pooled; run on the same documented machine each time.
34. **TopUpNet after "accepted" without callback:** Which state while waiting and what if no callback arrives? **Suggested default:** the payment stays SentToBiller after "accepted"; if no callback arrives within a configurable period, it becomes Unknown and follows the Unknown rules; no automatic refund.
35. **Meaning of Refunded (follow-up to Q7):** Section 2.5 of the brief defines Failed to Refunded as the hold being released to the wallet. **Suggested default:** replace the Q7 default with the brief's rule: Refunded is reached only from Failed after the hold is released, Unknown is never refunded automatically, and refunds of Completed payments are handled separately (Q29).
>>>>>>> e4959c86d47004b8ef2845cca9ae7deea4281a94
