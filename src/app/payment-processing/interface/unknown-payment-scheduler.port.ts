/** Starts the status queries (1, 5, 15 minutes) for a payment that became Unknown. */
export interface UnknownPaymentSchedulerPort {
  scheduleForUnknownPayment(
    paymentReference: string,
    billerCode: string,
  ): unknown;
}
