# Fraud checks: decisions on points the brief leaves open

1. The minimum and maximum single payment apply to the bill amount. The daily limit applies to the total, fee included.
2. The daily limit is chosen from the configuration by the account's verification level (basic or verified).
3. Rejected payments count in the velocity window, whatever rejected them, except those rejected
   with ACCOUNT_BLOCKED or VELOCITY_BLOCKED.
4. The velocity block does not change the account status. It is derived from a payment rejected with
   VELOCITY_EXCEEDED in the last 10 minutes. Attempts during the block are rejected with VELOCITY_BLOCKED.
5. "The day" is the calendar day in Africa/Cairo.

Rule for the orchestration: failure_reason stores the fraud reason text exactly (for example
VELOCITY_EXCEEDED), because the activity query depends on it.
