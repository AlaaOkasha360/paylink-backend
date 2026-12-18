import { CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DomainError } from '../../../lib/error/domain.error';

export type Role = 'CUSTOMER' | 'SUPPORT' | 'ADMIN';

const ROLES_KEY = 'paylink:roles';

interface HeaderRequest {
  headers: Record<string, string | string[] | undefined>;
}

function header(request: HeaderRequest, name: string): string | undefined {
  const value = request.headers[name];
  const single = Array.isArray(value) ? value[0] : value;
  return single?.trim() || undefined;
}

/** Marks a route as open to the given roles only. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/**
 * There is no login in this project: the caller states who he is with headers
 * (x-role, x-account-id, x-actor-id). A real deployment would replace this guard with JWT.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!allowed || allowed.length === 0) return true;

    const role = header(context.switchToHttp().getRequest<HeaderRequest>(), 'x-role')?.toUpperCase();
    if (!role) throw new DomainError('UNAUTHORIZED', 'The x-role header is required');
    if (!allowed.includes(role as Role)) throw new DomainError('FORBIDDEN', `Role ${role} may not use this endpoint`);
    return true;
  }
}

/** The customer making the request, from the x-account-id header. */
export const CallerAccountId = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const id = header(context.switchToHttp().getRequest<HeaderRequest>(), 'x-account-id');
  if (!id) throw new DomainError('UNAUTHORIZED', 'The x-account-id header is required');
  return id;
});

/** The staff member making the request (x-actor-id, or his role when absent). Written to the audit log. */
export const ActorId = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const request = context.switchToHttp().getRequest<HeaderRequest>();
  return header(request, 'x-actor-id') ?? header(request, 'x-role')?.toUpperCase() ?? 'SUPPORT';
});

/** The Idempotency-Key header, or an empty string so the service can reject it with a clear code. */
export const IdempotencyKey = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  return header(context.switchToHttp().getRequest<HeaderRequest>(), 'idempotency-key') ?? '';
});
