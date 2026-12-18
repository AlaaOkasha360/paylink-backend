import type { ArgumentsHost } from '@nestjs/common';
import { DomainError } from '../../../lib/error/domain.error';
import { DomainErrorFilter } from './domain-error.filter';

function run(code: string) {
  const json = jest.fn();
  const status = jest.fn((_code: number) => ({ json }));
  const host = { switchToHttp: () => ({ getResponse: () => ({ status }) }) } as unknown as ArgumentsHost;
  new DomainErrorFilter().catch(new DomainError(code, 'message'), host);
  return { status: status.mock.calls[0][0] as number, body: json.mock.calls[0][0] as unknown };
}

describe('DomainErrorFilter', () => {
  it.each([
    ['VALIDATION_ERROR', 400],
    ['UNAUTHORIZED', 401],
    ['FORBIDDEN', 403],
    ['PAYMENT_NOT_FOUND', 404],
    ['ACCOUNT_NOT_FOUND', 404],
    ['IDEMPOTENCY_KEY_REUSED', 422],
    ['INSUFFICIENT_FUNDS', 422],
  ])('maps %s to %i', (code, expected) => {
    expect(run(code).status).toBe(expected);
  });

  it('answers 422 for a business code it does not know, never 500', () => {
    expect(run('SOMETHING_NEW').status).toBe(422);
  });

  it('keeps the code in the body so the client can react to it', () => {
    expect(run('FORBIDDEN').body).toEqual({ statusCode: 403, code: 'FORBIDDEN', message: 'message' });
  });
});
