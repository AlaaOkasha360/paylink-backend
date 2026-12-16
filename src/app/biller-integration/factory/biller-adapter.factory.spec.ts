import { DomainError } from '../../../lib/error/domain.error';
import { Money } from '../../../lib/utils/money';
import { BillerErrorCode } from '../enum/biller-error-code.enum';
import type { BillerAdapter } from '../interface/biller-adapter.port';
import { BillerAdapterFactory } from './biller-adapter.factory';

function makeStubAdapter(billerCode: string): BillerAdapter {
  return {
    billerCode,
    inquire: jest.fn().mockResolvedValue({
      billIdentifier: '123',
      billAmount: Money.fromDecimalString('100.00'),
    }),
    pay: jest.fn().mockResolvedValue({ status: 'COMPLETED' }),
    queryStatus: jest.fn().mockResolvedValue({ status: 'COMPLETED' }),
  };
}

describe('BillerAdapterFactory', () => {
  it('resolves configured adapters case-insensitively', () => {
    const electro = makeStubAdapter('electroco');
    const aqua = makeStubAdapter('aquaco');
    const factory = new BillerAdapterFactory([electro, aqua]);

    expect(factory.getAdapter('electroco')).toBe(electro);
    expect(factory.getAdapter('  AQUACO ')).toBe(aqua);
    expect(factory.listSupportedBillers()).toEqual(['aquaco', 'electroco']);
  });

  it('rejects unknown billers with UNKNOWN_BILLER DomainError (US-19)', () => {
    const factory = new BillerAdapterFactory([makeStubAdapter('electroco')]);

    expect(() => factory.getAdapter('gasco')).toThrow(DomainError);
    try {
      factory.getAdapter('gasco');
    } catch (error) {
      expect((error as DomainError).code).toBe(BillerErrorCode.UNKNOWN_BILLER);
    }
  });

  it('registers a new biller adapter dynamically without modifying factory logic', () => {
    const factory = new BillerAdapterFactory([makeStubAdapter('electroco')]);
    const gasCo = makeStubAdapter('gasco');

    factory.registerAdapter(gasCo);

    expect(factory.getAdapter('gasco')).toBe(gasCo);
    expect(factory.listSupportedBillers()).toEqual(['electroco', 'gasco']);
  });
});
