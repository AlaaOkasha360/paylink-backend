import { Money } from '../../src/lib/utils/money';
import { BillerAdapterFactory } from '../../src/app/biller-integration/factory/biller-adapter.factory';
import type {
  BillerAdapter,
  BillerPaymentResult,
  BillerQueryResult,
  BillInquiryInput,
  BillInquiryResult,
} from '../../src/app/biller-integration/interface/biller-adapter.port';

/**
 * Sample newly added biller adapter (e.g., GasCo for natural gas bills)
 * demonstrating Open/Closed extensibility without editing existing modules.
 */
class GasCoAdapter implements BillerAdapter {
  public readonly billerCode = 'gasco';

  async inquire(input: BillInquiryInput): Promise<BillInquiryResult> {
    return {
      billIdentifier: input.billIdentifier,
      billAmount: Money.fromDecimalString('75.00'),
      customerName: 'GasCo Customer',
    };
  }

  async pay(
    paymentReference: string,
    _input: BillInquiryInput,
    _billAmount: Money,
  ): Promise<BillerPaymentResult> {
    return {
      status: 'COMPLETED',
      billerReference: `GASCO-TX-${paymentReference}`,
    };
  }

  async queryStatus(_paymentReference: string): Promise<BillerQueryResult> {
    return { status: 'COMPLETED' };
  }
}

/**
 * Hard Case 8 (Brief Section 2.7 + NFR-4 Modifiability):
 * "A new biller must be added" ->
 * Only a new integration adapter and configuration registration are added;
 * existing adapters, factory logic, and all other modules stay unchanged.
 */
describe('Hard Case 8: Adding a new biller touches only integration & config', () => {
  it('registers and executes a brand-new biller adapter through BillerAdapterFactory with zero changes to existing modules', async () => {
    const existingStub: BillerAdapter = {
      billerCode: 'electroco',
      inquire: jest.fn(),
      pay: jest.fn().mockResolvedValue({ status: 'COMPLETED' }),
      queryStatus: jest.fn(),
    };

    const factory = new BillerAdapterFactory([existingStub]);
    expect(() => factory.getAdapter('gasco')).toThrow();

    // Add new biller purely via adapter + configuration registration
    factory.registerAdapter(new GasCoAdapter());

    const gasAdapter = factory.getAdapter('gasco');
    const inquiry = await gasAdapter.inquire({
      billerCode: 'gasco',
      serviceCode: 'gas',
      billIdentifier: 'GAS-5510',
    });
    expect(inquiry.billAmount.toDecimalString()).toBe('75.00');

    const payRes = await gasAdapter.pay(
      'PAY-HC8-001',
      { billerCode: 'gasco', serviceCode: 'gas', billIdentifier: 'GAS-5510' },
      inquiry.billAmount,
    );
    expect(payRes).toEqual({
      status: 'COMPLETED',
      billerReference: 'GASCO-TX-PAY-HC8-001',
    });

    // Existing billers continue to resolve untouched
    expect(factory.getAdapter('electroco')).toBe(existingStub);
  });
});
