import { parseInquiry, parsePage, parsePay, parseReason } from './payment-validation';

const valid = { billerCode: 'electroco', serviceType: 'ELECTRICITY', billIdentifier: 'M-1', amount: '350.00' };

describe('request validation', () => {
  it('accepts a valid payment and trims the text', () => {
    expect(parsePay({ ...valid, billerCode: ' electroco ' })).toMatchObject({ billerCode: 'electroco', amount: '350.00' });
  });

  it.each([
    ['a body that is not an object', 'x'],
    ['an array', []],
    ['a missing biller', { ...valid, billerCode: undefined }],
    ['an empty identifier', { ...valid, billIdentifier: '  ' }],
    ['an unknown service type', { ...valid, serviceType: 'GAS' }],
    ['a number as the amount', { ...valid, amount: 350 }],
    ['a non-string field', { ...valid, fields: { a: 1 } }],
  ])('rejects %s', (_name, body) => {
    expect(() => parsePay(body)).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  it('does not need an amount for an inquiry', () => {
    expect(parseInquiry({ ...valid, amount: undefined }).billIdentifier).toBe('M-1');
  });

  it('needs a reason to block', () => {
    expect(parseReason({ reason: 'fraud report' })).toBe('fraud report');
    expect(() => parseReason({})).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  it('reads paging with defaults and rejects garbage', () => {
    expect(parsePage({})).toEqual({ limit: 20, offset: 0 });
    expect(parsePage({ limit: '5', offset: '10' })).toEqual({ limit: 5, offset: 10 });
    expect(() => parsePage({ limit: '-1' })).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(() => parsePage({ offset: 'abc' })).toThrow(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});
