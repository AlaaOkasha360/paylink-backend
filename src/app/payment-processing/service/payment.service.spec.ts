import { DomainError } from "../../../lib/error/domain.error";
import { Money } from "../../../lib/utils/money";
import { FakeClock } from "../../../pkg/clock/clock.port";
import type { BillerPaymentResult } from "../../biller-integration/interface/biller-adapter.port";
import type { FraudEvaluationResult } from "../../fraud-checks/interface/fraud-checks.port";
import { PaymentStatus } from "../enum/payment-status.enum";
import type { PayRequest } from "../interface/payment-request";
import type { Payment } from "../model/payment.entity";
import type {
  NewStatusLog,
  PaymentRepository,
} from "../repository/payment.repository";
import { IdempotencyService } from "./idempotency.service";
import { PaymentService } from "./payment.service";
import { PaymentTransitions } from "./payment-transitions.service";

const money = (value: string) => Money.fromDecimalString(value);

const request: PayRequest = {
  billerCode: "electroco",
  serviceType: "ELECTRICITY",
  billIdentifier: "METER-1",
  amount: "350.00",
};

interface Options {
  fraud?: FraudEvaluationResult;
  holdError?: Error;
  pay?: () => Promise<BillerPaymentResult>;
  enabled?: boolean;
  billAmount?: string;
}

function setup(options: Options = {}) {
  const trace: string[] = [];
  const store = new Map<string, Payment>();
  const logs: NewStatusLog[] = [];

  const repository = {
    findByIdempotencyKey: async (accountId: string, key: string) =>
      [...store.values()].find(
        (p) => p.accountId === accountId && p.idempotencyKey === key,
      ) ?? null,
    insert: async (payment: Payment) => {
      store.set(payment.paymentReference, payment);
    },
    findByReference: async (reference: string) => store.get(reference) ?? null,
    findByReferenceForUpdate: async (reference: string) =>
      store.get(reference) ?? null,
    saveStatus: async (update: Partial<Payment>, log: NewStatusLog) => {
      const stored = [...store.values()].find((p) => p.id === update.id)!;
      Object.assign(stored, update);
      logs.push(log);
    },
    activity: async () => ({
      spentToday: Money.zero(),
      paymentsInWindow: 0,
      velocityBlockedAt: null,
    }),
  } as unknown as PaymentRepository;

  const transaction = {
    run: async (work: () => Promise<unknown>) => work(),
    lockAccount: jest.fn(async () => {
      trace.push("lock");
    }),
  } as never;

  const account = {
    accountId: "acc-1",
    walletId: "w-1",
    accountType: "CUSTOMER",
    verificationLevel: "BASIC",
    status: "ACTIVE",
  };
  const accounts = {
    findForPayment: async (id: string) => (id === "acc-1" ? account : null),
  };
  const catalog = {
    findService: async () => ({
      billerId: "b-1",
      billerCode: "electroco",
      serviceId: "s-1",
      serviceType: "ELECTRICITY",
      enabled: options.enabled ?? true,
    }),
  };
  const fees = { calculateFee: jest.fn(async () => money("2.50")) };
  const fraud = {
    activityWindow: () => ({
      dayStart: new Date(),
      windowStart: new Date(),
      blockStart: new Date(),
    }),
    evaluate: jest.fn(async () => options.fraud ?? { allowed: true }),
  };
  const wallet = {
    holdFunds: jest.fn(async () => {
      trace.push("hold");
      if (options.holdError) throw options.holdError;
    }),
  };
  const adapter = {
    inquire: async () => ({
      billIdentifier: "METER-1",
      billAmount: money(options.billAmount ?? "350.00"),
    }),
    pay: jest.fn(async () => {
      trace.push("biller");
      return options.pay ? options.pay() : { status: "COMPLETED" as const };
    }),
  };
  const billers = { getAdapter: () => adapter };
  const results = {
    applyBillerResult: jest.fn(async () => "APPLIED" as const),
  };
  const events = { publish: jest.fn(async () => undefined) };
  const scheduler = { scheduleForUnknownPayment: jest.fn() };

  const clock = new FakeClock();
  const service = new PaymentService(
    repository,
    new IdempotencyService(repository, transaction),
    new PaymentTransitions(repository, clock),
    transaction,
    accounts as never,
    catalog as never,
    fees as never,
    fraud as never,
    wallet as never,
    billers as never,
    results as never,
    events as never,
    clock,
    scheduler,
  );
  return {
    service,
    store,
    logs,
    wallet,
    adapter,
    results,
    events,
    scheduler,
    trace,
    fraud,
  };
}

describe("PaymentService.pay", () => {
  it("holds the money before the biller is called, then reports a completed result", async () => {
    const t = setup();
    const view = await t.service.pay("acc-1", "key-1", request);

    expect(t.trace.filter((step) => step !== "lock")).toEqual([
      "hold",
      "biller",
    ]);
    expect(t.trace.lastIndexOf("lock")).toBeLessThan(t.trace.indexOf("hold"));
    expect(t.wallet.holdFunds).toHaveBeenCalledWith(
      "w-1",
      money("352.50"),
      view.paymentReference,
      "acc-1",
    );
    expect(t.results.applyBillerResult).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "COMPLETED",
        source: "DIRECT",
        reference: view.paymentReference,
      }),
    );
    expect(t.logs.map((l) => l.toStatus)).toEqual([
      PaymentStatus.FUNDS_HELD,
      PaymentStatus.SENT_TO_BILLER,
    ]);
  });

  it("returns the original payment for a repeated key without a second hold or biller call", async () => {
    const t = setup();
    const first = await t.service.pay("acc-1", "key-1", request);
    const second = await t.service.pay("acc-1", "key-1", request);

    expect(second.paymentReference).toBe(first.paymentReference);
    expect(t.wallet.holdFunds).toHaveBeenCalledTimes(1);
    expect(t.adapter.pay).toHaveBeenCalledTimes(1);
  });

  it("rejects a reused key with a different request", async () => {
    const t = setup();
    await t.service.pay("acc-1", "key-1", request);
    await expect(
      t.service.pay("acc-1", "key-1", { ...request, amount: "351.00" }),
    ).rejects.toMatchObject({
      code: "IDEMPOTENCY_KEY_REUSED",
    });
  });

  it("stores the exact fraud reason and never touches the wallet or the biller", async () => {
    const t = setup({
      fraud: { allowed: false, reason: "DAILY_LIMIT_EXCEEDED" },
    });
    const view = await t.service.pay("acc-1", "key-1", request);

    expect(view.status).toBe(PaymentStatus.REJECTED);
    expect(view.failureReason).toBe("DAILY_LIMIT_EXCEEDED");
    expect(t.wallet.holdFunds).not.toHaveBeenCalled();
    expect(t.adapter.pay).not.toHaveBeenCalled();
  });

  it("rejects with INSUFFICIENT_FUNDS when the wallet cannot hold the total", async () => {
    const t = setup({
      holdError: new DomainError("INSUFFICIENT_FUNDS", "no money"),
    });
    const view = await t.service.pay("acc-1", "key-1", request);

    expect(view.status).toBe(PaymentStatus.REJECTED);
    expect(view.failureReason).toBe("INSUFFICIENT_FUNDS");
    expect(t.adapter.pay).not.toHaveBeenCalled();
  });

  it("passes a biller refusal to the result service with its reason", async () => {
    const t = setup({
      pay: async () => ({ status: "FAILED", failureReason: "INVALID_METER" }),
    });
    await t.service.pay("acc-1", "key-1", request);

    expect(t.results.applyBillerResult).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "FAILED", reason: "INVALID_METER" }),
    );
  });

  it("keeps a payment the biller only accepted in SENT_TO_BILLER and waits for the callback", async () => {
    const t = setup({ pay: async () => ({ status: "ACCEPTED" }) });
    const view = await t.service.pay("acc-1", "key-1", request);

    expect(view.status).toBe(PaymentStatus.SENT_TO_BILLER);
    expect(t.results.applyBillerResult).not.toHaveBeenCalled();
  });

  it.each([
    ["a timeout", async () => ({ status: "TIMEOUT" as const })],
    [
      "an error",
      async (): Promise<BillerPaymentResult> => {
        throw new Error("socket hang up");
      },
    ],
  ])(
    "marks the payment UNKNOWN after %s: no refund, retries scheduled, event published",
    async (_name, pay) => {
      const t = setup({ pay });
      const view = await t.service.pay("acc-1", "key-1", request);

      expect(view.status).toBe(PaymentStatus.UNKNOWN);
      expect(t.results.applyBillerResult).not.toHaveBeenCalled();
      expect(t.scheduler.scheduleForUnknownPayment).toHaveBeenCalledWith(
        view.paymentReference,
        "electroco",
      );
      expect(t.events.publish).toHaveBeenCalledWith(
        expect.objectContaining({ type: "PaymentUnknown" }),
      );
    },
  );

  it("does not overwrite a result that arrived while the biller call was running", async () => {
    const t = setup();
    t.adapter.pay.mockImplementationOnce(async () => {
      const stored = [...t.store.values()][0];
      stored.status = PaymentStatus.COMPLETED; // the callback won the race
      return { status: "TIMEOUT" as const };
    });
    const view = await t.service.pay("acc-1", "key-1", request);

    expect(view.status).toBe(PaymentStatus.COMPLETED);
    expect(t.events.publish).not.toHaveBeenCalled();
    expect(t.scheduler.scheduleForUnknownPayment).not.toHaveBeenCalled();
  });

  it("refuses an amount that differs from the bill", async () => {
    const t = setup({ billAmount: "360.00" });
    await expect(
      t.service.pay("acc-1", "key-1", request),
    ).rejects.toMatchObject({ code: "BILL_AMOUNT_MISMATCH" });
    expect(t.store.size).toBe(0);
  });

  it.each(["0", "-5.00", "abc", "10.999"])(
    "refuses the invalid amount %s",
    async (amount) => {
      const t = setup();
      await expect(
        t.service.pay("acc-1", "key-1", { ...request, amount }),
      ).rejects.toMatchObject({
        code: "INVALID_AMOUNT",
      });
    },
  );

  it("refuses a disabled biller and an unknown account", async () => {
    await expect(
      setup({ enabled: false }).service.pay("acc-1", "k", request),
    ).rejects.toMatchObject({
      code: "BILLER_DISABLED",
    });
    await expect(
      setup().service.pay("nobody", "k", request),
    ).rejects.toMatchObject({
      code: "ACCOUNT_NOT_FOUND",
    });
  });
});

describe("PaymentService.inquire", () => {
  it("returns the bill with the fee and the total", async () => {
    const t = setup();
    const response = await t.service.inquire("acc-1", request);

    expect(response).toMatchObject({
      billAmount: "350.00",
      serviceFee: "2.50",
      totalAmount: "352.50",
    });
    expect(t.store.size).toBe(0);
  });
});
