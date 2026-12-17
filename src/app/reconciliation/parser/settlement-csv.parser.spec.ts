import { BillerSettlementStatus } from '../enum/reconciliation.enum';
import {
  parseSettlementCsv,
  SettlementCsvValidationError,
} from './settlement-csv.parser';

describe('parseSettlementCsv', () => {
  it('parses valid rows with exact Money values and normalizes status aliases', () => {
    const csv = [
      'payment_reference,amount,status',
      'PAY-1001,350.00,PAID',
      'PAY-1002,100.50,COMPLETED',
      'PAY-1003,75.25,FAILED',
    ].join('\n');

    const rows = parseSettlementCsv(csv);

    expect(rows).toHaveLength(3);
    expect(rows[0].paymentReference).toBe('PAY-1001');
    expect(rows[0].amount.toDecimalString()).toBe('350.00');
    expect(rows[0].status).toBe(BillerSettlementStatus.COMPLETED);
    expect(rows[2].status).toBe(BillerSettlementStatus.FAILED);
  });

  it('rejects empty files and files missing required headers', () => {
    expect(() => parseSettlementCsv('   \n  ')).toThrow(
      SettlementCsvValidationError,
    );

    try {
      parseSettlementCsv('ref,total\nPAY-1,10.00');
      fail('Expected validation error');
    } catch (error) {
      expect(error).toBeInstanceOf(SettlementCsvValidationError);
      expect((error as SettlementCsvValidationError).errors).toEqual(
        expect.arrayContaining([
          'Missing required column: payment_reference',
          'Missing required column: amount',
          'Missing required column: status',
        ]),
      );
    }
  });

  it('rejects malformed rows as a whole and reports every row-level error', () => {
    const csv = [
      'payment_reference,amount,status',
      'PAY-1,abc,COMPLETED',
      'PAY-2,-10.00,UNKNOWN_STATUS',
      'PAY-1,20.00,COMPLETED',
    ].join('\n');

    try {
      parseSettlementCsv(csv);
      fail('Expected validation error');
    } catch (error) {
      expect(error).toBeInstanceOf(SettlementCsvValidationError);
      const errors = (error as SettlementCsvValidationError).errors;
      expect(errors.length).toBeGreaterThanOrEqual(4);
      expect(errors.join('\n')).toContain('invalid decimal amount');
      expect(errors.join('\n')).toContain('cannot be negative');
      expect(errors.join('\n')).toContain('unsupported status');
      expect(errors.join('\n')).toContain('duplicate payment_reference');
    }
  });
});
