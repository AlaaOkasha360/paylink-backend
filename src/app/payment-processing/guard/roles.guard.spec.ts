import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

function context(headers: Record<string, string>, roles: string[] | undefined) {
  const reflector = { getAllAndOverride: () => roles } as unknown as Reflector;
  const ctx = {
    getHandler: () => undefined,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext;
  return { guard: new RolesGuard(reflector), ctx };
}

describe('RolesGuard', () => {
  it('lets a route without roles through', () => {
    const { guard, ctx } = context({}, undefined);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('lets an allowed role through, whatever its case', () => {
    const { guard, ctx } = context({ 'x-role': 'support' }, ['SUPPORT', 'ADMIN']);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('answers UNAUTHORIZED without a role', () => {
    const { guard, ctx } = context({}, ['SUPPORT']);
    expect(() => guard.canActivate(ctx)).toThrow(expect.objectContaining({ code: 'UNAUTHORIZED' }));
  });

  it('answers FORBIDDEN for a customer on a support route', () => {
    const { guard, ctx } = context({ 'x-role': 'CUSTOMER' }, ['SUPPORT', 'ADMIN']);
    expect(() => guard.canActivate(ctx)).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
  });
});
