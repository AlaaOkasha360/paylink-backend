import { createHash } from 'node:crypto';
import { Money } from '../../../../lib/utils/money';

/** JSON with sorted keys and normalised money, so only a real change alters the hash. */
function canonical(value: unknown): string {
  if (value instanceof Money) return JSON.stringify(value.toDecimalString());
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const entries = Object.entries(value)
    .filter(([, field]) => field !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, field]) => `${JSON.stringify(name)}:${canonical(field)}`);
  return `{${entries.join(',')}}`;
}

export function hashRequest(request: object): string {
  return createHash('sha256').update(canonical(request)).digest('hex');
}
