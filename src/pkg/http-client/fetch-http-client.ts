import { Injectable } from '@nestjs/common';
import {
  HttpClientPort,
  HttpRequest,
  HttpResponse,
  HttpTimeoutError,
} from './http-client.port';

/**
 * Non-blocking HTTP client backed by Node 24's built-in fetch API with
 * per-request AbortController timeouts so slow upstreams never block other
 * concurrent requests.
 */
@Injectable()
export class FetchHttpClient implements HttpClientPort {
  async request(req: HttpRequest): Promise<HttpResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs);

    try {
      const response = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        signal: controller.signal,
      });

      const body = await response.text();
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key.toLowerCase()] = value;
      });

      return {
        status: response.status,
        headers,
        body,
      };
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === 'AbortError' || error.name === 'TimeoutError')
      ) {
        throw new HttpTimeoutError(req.url, req.timeoutMs);
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
