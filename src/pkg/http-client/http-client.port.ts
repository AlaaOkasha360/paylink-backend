import { DomainError } from '../../lib/error/domain.error';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface HttpRequest {
  url: string;
  method: HttpMethod;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

/**
 * Thrown by HttpClientPort implementations when an outbound HTTP call
 * exceeds its configured timeout without receiving a response.
 */
export class HttpTimeoutError extends DomainError {
  constructor(url: string, timeoutMs: number) {
    super(
      'HTTP_TIMEOUT',
      `HTTP request to ${url} timed out after ${timeoutMs}ms`,
    );
    this.name = 'HttpTimeoutError';
  }
}

/**
 * Reusable, biller-neutral HTTP client contract used by integration adapters.
 */
export interface HttpClientPort {
  request(req: HttpRequest): Promise<HttpResponse>;
}

export const HTTP_CLIENT_PORT = Symbol('HTTP_CLIENT_PORT');
