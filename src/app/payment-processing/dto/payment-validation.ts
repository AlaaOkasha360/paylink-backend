import { DomainError } from '../../../lib/error/domain.error';
import type { CatalogServiceType } from '../../biller-catalog/interface/biller-catalog.port';
import type { InquiryRequest, PayRequest } from '../interface/payment-request';

const SERVICE_TYPES: CatalogServiceType[] = ['ELECTRICITY', 'WATER', 'MOBILE', 'INTERNET'];

function fail(message: string): never {
  throw new DomainError('VALIDATION_ERROR', message);
}

function record(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) fail('The body must be a JSON object');
  return body as Record<string, unknown>;
}

function text(source: Record<string, unknown>, name: string, maxLength: number): string {
  const value = source[name];
  if (typeof value !== 'string' || !value.trim()) fail(`${name} is required`);
  if (value.length > maxLength) fail(`${name} is too long`);
  return value.trim();
}

function fields(source: Record<string, unknown>): Record<string, string> | undefined {
  const value = source.fields;
  if (value === undefined) return undefined;
  const object = record(value);
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(object)) {
    if (typeof entry !== 'string') fail(`fields.${key} must be a string`);
    result[key] = entry;
  }
  return result;
}

export function parseInquiry(body: unknown): InquiryRequest {
  const source = record(body);
  const serviceType = text(source, 'serviceType', 30) as CatalogServiceType;
  if (!SERVICE_TYPES.includes(serviceType)) fail(`serviceType must be one of ${SERVICE_TYPES.join(', ')}`);
  return {
    billerCode: text(source, 'billerCode', 50),
    serviceType,
    billIdentifier: text(source, 'billIdentifier', 150),
    fields: fields(source),
  };
}

export function parsePay(body: unknown): PayRequest {
  return { ...parseInquiry(body), amount: text(record(body), 'amount', 20) };
}

export function parseReason(body: unknown): string {
  return text(record(body), 'reason', 500);
}

function whole(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (!/^\d{1,6}$/.test(value)) fail(`${name} must be a non-negative integer`);
  return Number(value);
}

export function parsePage(query: { limit?: string; offset?: string }): { limit: number; offset: number } {
  return { limit: whole(query.limit, 'limit', 20), offset: whole(query.offset, 'offset', 0) };
}
