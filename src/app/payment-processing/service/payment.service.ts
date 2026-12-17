import { randomUUID } from "node:crypto";
import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { TransactionRunner } from "../../../lib/db/transaction-runner";
import { DI_TOKENS } from "../../../lib/di/tokens";
import { DomainError } from "../../../lib/error/domain.error";
import type { DomainEventBus } from "../../../lib/event/domain-event-bus.port";
import { Money } from "../../../lib/utils/money";
import type { ClockPort } from "../../../pkg/clock/clock.port";
import type {
  AccountPort,
  PaymentAccount,
} from "../../accounts-wallet/interface/account.port";
import type { WalletPort } from "../../accounts-wallet/interface/accounts-wallet.port";
import type {
  BillerAdapter,
  BillerAdapterFactoryPort,
} from "../../biller-integration/interface/biller-adapter.port";
import type {
  BillerCatalogPort,
  CatalogService,
} from "../../biller-catalog/interface/biller-catalog.port";
import type { FeeCalculatorPort } from "../../fees-commissions/interface/fees-commissions.port";
import type { FraudCheckPort } from "../../fraud-checks/interface/fraud-checks.port";
import { PaymentEventType, PaymentStatus } from "../enum/payment-status.enum";
import type {
  InquiryRequest,
  InquiryResponse,
  PayRequest,
  PaymentView,
} from "../interface/payment-request";
import type { PaymentResultPort } from "../interface/payment-result.port";
import type { UnknownPaymentSchedulerPort } from "../interface/unknown-payment-scheduler.port";
import type { Payment } from "../model/payment.entity";
import { PaymentRepository } from "../repository/payment.repository";
import { IdempotencyService } from "./idempotency.service";
import { PaymentTransitions } from "./payment-transitions.service";

/**
 * Payment orchestration. The order matters:
 *   1. replay of the same Idempotency-Key  2. catalog, bill inquiry, fee
 *   3. insert INITIATED (one per key)       4. ONE transaction: account lock, fraud checks,
 *      wallet hold, status FUNDS_HELD -> SENT_TO_BILLER (or REJECTED)
 *   5. only after that commit the biller is called. Money is held before the biller is
 *      asked, and any doubt (timeout, error) is UNKNOWN: never refunded automatically.
 */
@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name);

  constructor(
    private readonly payments: PaymentRepository,
    private readonly idempotency: IdempotencyService,
    private readonly transitions: PaymentTransitions,
    private readonly transaction: TransactionRunner,
    @Inject(DI_TOKENS.ACCOUNT_PORT) private readonly accounts: AccountPort,
    @Inject(DI_TOKENS.BILLER_CATALOG_PORT)
    private readonly catalog: BillerCatalogPort,
    @Inject(DI_TOKENS.FEE_CALCULATOR_PORT)
    private readonly fees: FeeCalculatorPort,
    @Inject(DI_TOKENS.FRAUD_CHECK_PORT) private readonly fraud: FraudCheckPort,
    @Inject(DI_TOKENS.WALLET_PORT) private readonly wallet: WalletPort,
    @Inject(DI_TOKENS.BILLER_ADAPTER_FACTORY)
    private readonly billers: BillerAdapterFactoryPort,
    @Inject(DI_TOKENS.PAYMENT_RESULT_PORT)
    private readonly results: PaymentResultPort,
    @Inject(DI_TOKENS.DOMAIN_EVENT_BUS)
    private readonly eventBus: DomainEventBus,
    @Inject(DI_TOKENS.CLOCK_PORT) private readonly clock: ClockPort,
    @Optional()
    @Inject(DI_TOKENS.UNKNOWN_PAYMENT_SCHEDULER)
    private readonly scheduler?: UnknownPaymentSchedulerPort,
  ) {}

  async inquire(
    accountId: string,
    request: InquiryRequest,
  ): Promise<InquiryResponse> {
    await this.requireAccount(accountId);
    const service = await this.requireService(request);
    const bill = await this.billerFor(service).inquire(
      this.inquiryInput(request),
    );
    const fee = await this.fees.calculateFee(
      service.billerId,
      service.serviceType,
      bill.billAmount,
      this.clock.now(),
    );
    return {
      billIdentifier: bill.billIdentifier,
      billAmount: bill.billAmount.toDecimalString(),
      serviceFee: fee.toDecimalString(),
      totalAmount: bill.billAmount.add(fee).toDecimalString(),
      customerName: bill.customerName,
      expiresAt: bill.expiresAt?.toISOString(),
    };
  }

  async pay(
    accountId: string,
    idempotencyKey: string,
    request: PayRequest,
  ): Promise<PaymentView> {
    const account = await this.requireAccount(accountId);
    const requestHash = this.idempotency.hash(request);

    const replay = await this.idempotency.findReplay(
      accountId,
      idempotencyKey,
      requestHash,
    );
    if (replay) return this.view(replay);

    const service = await this.requireService(request);
    const adapter = this.billerFor(service);
    const input = this.inquiryInput(request);

    const amount = this.parseAmount(request.amount);
    const bill = await adapter.inquire(input);
    if (!bill.billAmount.equals(amount)) {
      throw new DomainError(
        "BILL_AMOUNT_MISMATCH",
        "The amount does not match the bill",
      );
    }
    const now = this.clock.now();
    const fee = await this.fees.calculateFee(
      service.billerId,
      service.serviceType,
      amount,
      now,
    );

    const draft = this.newPayment(
      account,
      service,
      request,
      idempotencyKey,
      requestHash,
      amount,
      fee,
      now,
    );
    const { payment, created } = await this.idempotency.insertOnce(draft);
    if (!created) return this.view(payment);

    await this.reserve(payment, account);
    if (payment.status === PaymentStatus.SENT_TO_BILLER) {
      await this.callBiller(payment, adapter, input);
    }
    return this.view(
      (await this.payments.findByReference(payment.paymentReference)) ??
        payment,
    );
  }

  /** Fraud checks and the hold in one transaction, under the account lock. */
  private async reserve(
    payment: Payment,
    account: PaymentAccount,
  ): Promise<void> {
    await this.transaction.run(async () => {
      await this.transaction.lockAccount(payment.accountId);
      const fresh =
        (await this.accounts.findForPayment(payment.accountId)) ?? account;

      const activity = await this.payments.activity({
        accountId: payment.accountId,
        ...this.fraud.activityWindow(this.clock.now()),
      });
      const verdict = await this.fraud.evaluate({
        account: {
          accountId: fresh.accountId,
          verificationLevel: fresh.verificationLevel,
          status: fresh.status,
        },
        billAmount: payment.billAmount,
        totalAmount: payment.totalAmount,
        activity,
      });
      if (!verdict.allowed) {
        await this.transitions.apply(
          payment,
          PaymentEventType.REJECT,
          "FRAUD_CHECK",
          verdict.reason,
        );
        return;
      }

      try {
        await this.wallet.holdFunds(
          payment.walletId,
          payment.totalAmount,
          payment.paymentReference,
          payment.accountId,
        );
      } catch (error) {
        if (
          error instanceof DomainError &&
          error.code === "INSUFFICIENT_FUNDS"
        ) {
          await this.transitions.apply(
            payment,
            PaymentEventType.REJECT,
            "WALLET_HOLD",
            error.code,
          );
          return;
        }
        throw error;
      }
      await this.transitions.apply(
        payment,
        PaymentEventType.HOLD_FUNDS,
        "WALLET_HOLD",
      );
      await this.transitions.apply(
        payment,
        PaymentEventType.SEND,
        "BILLER_REQUEST",
      );
    });
  }

  /** Outside any transaction: the biller can be slow and the hold is already committed. */
  private async callBiller(
    payment: Payment,
    adapter: BillerAdapter,
    input: ReturnType<PaymentService["inquiryInput"]>,
  ) {
    let outcome: "COMPLETED" | "FAILED" | "PENDING" | "UNKNOWN";
    let reason: string | undefined;
    let billerReference: string | undefined;
    try {
      const result = await adapter.pay(
        payment.paymentReference,
        input,
        payment.billAmount,
      );
      billerReference = result.billerReference;
      reason = result.failureReason;
      outcome =
        result.status === "COMPLETED"
          ? "COMPLETED"
          : result.status === "FAILED"
            ? "FAILED"
            : result.status === "ACCEPTED"
              ? "PENDING"
              : "UNKNOWN";
    } catch (error) {
      this.logger.warn(
        `Biller call for ${payment.paymentReference} failed: ${String(error)}`,
      );
      outcome = "UNKNOWN";
    }

    if (outcome === "COMPLETED" || outcome === "FAILED") {
      await this.results.applyBillerResult({
        reference: payment.paymentReference,
        outcome,
        source: "DIRECT",
        billerReference,
        reason,
      });
    } else if (outcome === "UNKNOWN") {
      await this.markUnknown(payment);
    } // PENDING: the biller accepted it and will call back.
  }

  /** Never a refund: only the retries, the callback or reconciliation can decide. */
  private async markUnknown(payment: Payment): Promise<void> {
    const changed = await this.transaction.run(async () => {
      const current = await this.payments.findByReferenceForUpdate(
        payment.paymentReference,
      );
      // A callback may have decided the payment while we waited for the biller.
      if (!current || current.status !== PaymentStatus.SENT_TO_BILLER)
        return false;
      await this.transitions.apply(
        current,
        PaymentEventType.TIMEOUT,
        "BILLER_TIMEOUT",
      );
      return true;
    });
    if (!changed) return;

    this.scheduler?.scheduleForUnknownPayment(
      payment.paymentReference,
      payment.billerCode,
    );
    await this.eventBus.publish({
      type: "PaymentUnknown",
      paymentReference: payment.paymentReference,
      accountId: payment.accountId,
      billerCode: payment.billerCode,
      totalAmount: payment.totalAmount.toDecimalString(),
      occurredAt: this.clock.now().toISOString(),
    });
  }

  private newPayment(
    account: PaymentAccount,
    service: CatalogService,
    request: PayRequest,
    idempotencyKey: string,
    requestHash: string,
    amount: Money,
    fee: Money,
    now: Date,
  ): Payment {
    return {
      id: randomUUID(),
      paymentReference: `PL-${randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase()}`,
      idempotencyKey,
      requestHash,
      accountId: account.accountId,
      walletId: account.walletId,
      billerId: service.billerId,
      billerCode: service.billerCode,
      serviceId: service.serviceId,
      agentId: account.accountType === "AGENT" ? account.accountId : null,
      billIdentifier: request.billIdentifier,
      billAmount: amount,
      serviceFee: fee,
      totalAmount: amount.add(fee),
      status: PaymentStatus.INITIATED,
      failureReason: null,
      retryCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  }

  private async requireAccount(accountId: string): Promise<PaymentAccount> {
    const account = await this.accounts.findForPayment(accountId);
    if (!account)
      throw new DomainError(
        "ACCOUNT_NOT_FOUND",
        `Account ${accountId} not found`,
      );
    return account;
  }

  private async requireService(
    request: InquiryRequest,
  ): Promise<CatalogService> {
    const service = await this.catalog.findService(
      request.billerCode,
      request.serviceType,
    );
    if (!service)
      throw new DomainError("BILLER_NOT_FOUND", "Unknown biller or service");
    if (!service.enabled)
      throw new DomainError(
        "BILLER_DISABLED",
        "This biller or service is disabled",
      );
    return service;
  }

  private billerFor(service: CatalogService): BillerAdapter {
    return this.billers.getAdapter(service.billerCode);
  }

  private inquiryInput(request: InquiryRequest) {
    return {
      billerCode: request.billerCode,
      serviceCode: request.serviceType,
      billIdentifier: request.billIdentifier,
      fields: request.fields,
    };
  }

  private parseAmount(value: string): Money {
    try {
      const amount = Money.fromDecimalString(value);
      if (amount.isPositive()) return amount;
    } catch {
      // falls through to the error below
    }
    throw new DomainError(
      "INVALID_AMOUNT",
      "amount must be a positive decimal with 2 digits at most",
    );
  }

  view(payment: Payment): PaymentView {
    return {
      paymentReference: payment.paymentReference,
      status: payment.status,
      billerCode: payment.billerCode,
      billIdentifier: payment.billIdentifier,
      billAmount: payment.billAmount.toDecimalString(),
      serviceFee: payment.serviceFee.toDecimalString(),
      totalAmount: payment.totalAmount.toDecimalString(),
      failureReason: payment.failureReason,
      createdAt: payment.createdAt.toISOString(),
      updatedAt: payment.updatedAt.toISOString(),
    };
  }
}
