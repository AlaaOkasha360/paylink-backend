import { Money } from '../../../lib/utils/money';
import { BillerSettlementStatus } from '../enum/reconciliation.enum';

export interface ParsedSettlementRow {
  paymentReference: string;
  amount: Money;
  status: BillerSettlementStatus;
  lineNumber: number;
}

export class SettlementCsvValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super(`Malformed settlement CSV (${errors.length} error(s))`);
    this.name = 'SettlementCsvValidationError';
  }
}

function normalizeStatus(raw: string): BillerSettlementStatus | null {
  const upper = raw.trim().toUpperCase();
  if (upper === 'COMPLETED' || upper === 'PAID' || upper === 'SUCCESS') {
    return BillerSettlementStatus.COMPLETED;
  }
  if (upper === 'FAILED' || upper === 'REFUSED') {
    return BillerSettlementStatus.FAILED;
  }
  return null;
}

/**
 * Pure CSV parser for biller nightly settlement files.
 * Validates all rows upfront using exact Money arithmetic and rejects the
 * entire file with all row-level errors if any row or header is invalid (US-33).
 */
export function parseSettlementCsv(csvContent: string): ParsedSettlementRow[] {
  const lines = csvContent
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    throw new SettlementCsvValidationError(['Settlement CSV file is empty']);
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const refIdx = headers.indexOf('payment_reference');
  const amountIdx = headers.indexOf('amount');
  const statusIdx = headers.indexOf('status');

  const headerErrors: string[] = [];
  if (refIdx === -1) headerErrors.push('Missing required column: payment_reference');
  if (amountIdx === -1) headerErrors.push('Missing required column: amount');
  if (statusIdx === -1) headerErrors.push('Missing required column: status');

  if (headerErrors.length > 0) {
    throw new SettlementCsvValidationError(headerErrors);
  }

  const rows: ParsedSettlementRow[] = [];
  const errors: string[] = [];
  const seenRefs = new Set<string>();

  for (let i = 1; i < lines.length; i += 1) {
    const lineNumber = i + 1;
    const cols = lines[i].split(',').map((c) => c.trim());

    if (cols.length < headers.length) {
      errors.push(`Line ${lineNumber}: expected ${headers.length} columns, got ${cols.length}`);
      continue;
    }

    const paymentReference = cols[refIdx];
    const amountRaw = cols[amountIdx];
    const statusRaw = cols[statusIdx];

    if (!paymentReference) {
      errors.push(`Line ${lineNumber}: payment_reference is empty`);
    } else if (seenRefs.has(paymentReference)) {
      errors.push(
        `Line ${lineNumber}: duplicate payment_reference "${paymentReference}" in file`,
      );
    } else {
      seenRefs.add(paymentReference);
    }

    let amount: Money | null = null;
    try {
      const parsed = Money.fromDecimalString(amountRaw);
      if (parsed.isNegative()) {
        errors.push(`Line ${lineNumber}: amount "${amountRaw}" cannot be negative`);
      } else {
        amount = parsed;
      }
    } catch {
      errors.push(`Line ${lineNumber}: invalid decimal amount "${amountRaw}"`);
    }

    const status = normalizeStatus(statusRaw);
    if (!status) {
      errors.push(`Line ${lineNumber}: unsupported status "${statusRaw}"`);
    }

    if (paymentReference && amount && status) {
      rows.push({
        paymentReference,
        amount,
        status,
        lineNumber,
      });
    }
  }

  if (errors.length > 0) {
    throw new SettlementCsvValidationError(errors);
  }

  return rows;
}
