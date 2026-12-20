import { DomainError } from '../../../../lib/error/domain.error';
import { Money } from '../../../../lib/utils/money';
import { BillerErrorCode } from '../../enum/biller-error-code.enum';

export interface NetCoBatchUploadRow {
  paymentReference: string;
  subscriberId: string;
  billAmount: Money;
}

export interface NetCoBatchResultRow {
  paymentReference: string;
  subscriberId: string;
  amount: Money;
  status: 'COMPLETED' | 'FAILED' | 'PENDING';
  billerReference?: string;
  failureReason?: string;
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Serializes queued PayLink internet payments into NetCo's daily upload CSV format.
 */
export function buildNetCoUploadCsv(rows: NetCoBatchUploadRow[]): string {
  const header = 'payment_reference,subscriber_id,amount';
  const body = rows.map((row) =>
    [
      row.paymentReference,
      row.subscriberId,
      row.billAmount.toDecimalString(),
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  return `${header}\n${body.join('\n')}${body.length > 0 ? '\n' : ''}`;
}

/**
 * Parses NetCo's next-morning result CSV file into strongly typed rows
 * using exact BigInt-backed Money values (zero floating point).
 */
export function parseNetCoResultCsv(csvText: string): NetCoBatchResultRow[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    throw new DomainError(
      BillerErrorCode.INVALID_CALLBACK_PAYLOAD,
      'NetCo result CSV must include a header and at least one result row',
    );
  }

  const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const refIdx = header.indexOf('payment_reference');
  const subIdx = header.indexOf('subscriber_id');
  const amtIdx = header.indexOf('amount');
  const statusIdx = header.indexOf('status');
  const billerRefIdx = header.indexOf('biller_reference');
  const reasonIdx = header.indexOf('failure_reason');

  if (refIdx === -1 || subIdx === -1 || amtIdx === -1 || statusIdx === -1) {
    throw new DomainError(
      BillerErrorCode.INVALID_CALLBACK_PAYLOAD,
      'NetCo result CSV header must include payment_reference, subscriber_id, amount, and status',
    );
  }

  const rows: NetCoBatchResultRow[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const paymentReference = cols[refIdx] ?? '';
    const subscriberId = cols[subIdx] ?? '';
    const rawAmount = cols[amtIdx] ?? '';
    const rawStatus = (cols[statusIdx] ?? '').toUpperCase();
    const billerReference =
      billerRefIdx >= 0 && cols[billerRefIdx] ? cols[billerRefIdx] : undefined;
    const failureReason =
      reasonIdx >= 0 && cols[reasonIdx] ? cols[reasonIdx] : undefined;

    if (!paymentReference || !subscriberId) {
      throw new DomainError(
        BillerErrorCode.INVALID_CALLBACK_PAYLOAD,
        `Missing payment_reference or subscriber_id on NetCo CSV line ${i + 1}`,
      );
    }

    let amount: Money;
    try {
      amount = Money.fromDecimalString(rawAmount);
    } catch {
      throw new DomainError(
        BillerErrorCode.INVALID_CALLBACK_PAYLOAD,
        `Invalid decimal amount "${rawAmount}" on NetCo CSV line ${i + 1}`,
      );
    }

    if (
      rawStatus !== 'COMPLETED' &&
      rawStatus !== 'FAILED' &&
      rawStatus !== 'PENDING'
    ) {
      throw new DomainError(
        BillerErrorCode.INVALID_CALLBACK_PAYLOAD,
        `Unsupported NetCo batch status "${rawStatus}" on line ${i + 1}`,
      );
    }

    rows.push({
      paymentReference,
      subscriberId,
      amount,
      status: rawStatus,
      billerReference,
      failureReason,
    });
  }

  return rows;
}
