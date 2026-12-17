import type {
  ApplyBillerResultStatus,
  PaymentResultPort,
} from '../../payment-processing/interface/payment-result.port';
import type {
  BillerAdapterFactoryPort,
  BillerQueryStatus,
} from '../interface/biller-adapter.port';
import type { BillerCommand } from './biller-command.interface';

export interface RetryCommandExecutionResult {
  commandId: string;
  paymentReference: string;
  billerCode: string;
  attemptNumber: number;
  queryStatus: BillerQueryStatus;
  resolved: boolean;
  applyResult?: ApplyBillerResultStatus;
  executedAt: Date;
}

/**
 * Command Pattern implementation encapsulating a single scheduled status
 * re-query for a payment in the Unknown state.
 *
 * Strictly enforces Section 2.5 & US-37:
 *  - Only calls queryStatus() (NEVER resubmits the payment to the biller)
 *  - Only triggers PaymentResultPort on a definitive COMPLETED or FAILED outcome
 *  - NEVER refunds an Unknown payment automatically
 */
export class RetryUnknownPaymentCommand
  implements BillerCommand<RetryCommandExecutionResult>
{
  public readonly commandId: string;

  constructor(
    public readonly paymentReference: string,
    public readonly billerCode: string,
    public readonly attemptNumber: number,
    public readonly scheduledAt: Date,
    private readonly adapterFactory: BillerAdapterFactoryPort,
    private readonly paymentResultPort: PaymentResultPort | undefined,
    private readonly executedAtProvider: () => Date,
  ) {
    this.commandId = `RETRY-${paymentReference}-#${attemptNumber}`;
  }

  async execute(): Promise<RetryCommandExecutionResult> {
    const adapter = this.adapterFactory.getAdapter(this.billerCode);
    const queryResult = await adapter.queryStatus(this.paymentReference);
    const executedAt = this.executedAtProvider();

    if (
      queryResult.status === 'COMPLETED' ||
      queryResult.status === 'FAILED'
    ) {
      const applyResult = this.paymentResultPort
        ? await this.paymentResultPort.applyBillerResult({
            reference: this.paymentReference,
            outcome: queryResult.status,
            source: 'RETRY',
            billerReference: queryResult.billerReference,
            reason: queryResult.failureReason,
          })
        : undefined;

      return {
        commandId: this.commandId,
        paymentReference: this.paymentReference,
        billerCode: this.billerCode,
        attemptNumber: this.attemptNumber,
        queryStatus: queryResult.status,
        resolved: true,
        applyResult,
        executedAt,
      };
    }

    return {
      commandId: this.commandId,
      paymentReference: this.paymentReference,
      billerCode: this.billerCode,
      attemptNumber: this.attemptNumber,
      queryStatus: queryResult.status,
      resolved: false,
      executedAt,
    };
  }
}
