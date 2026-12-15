import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import type { FastifyInstance, InjectOptions } from 'fastify';

export const APP_SCHEME = 'app';
export const APP_HOST = 'sleep-cycle-reader';
/** Stable across launches, unlike an ephemeral port, so browser storage (the theme) persists. */
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

// Fetch forbids a body, even an empty one, with these statuses.
const BODYLESS_STATUSES = new Set([204, 205, 304]);

export function isAppUrl(url: string): boolean {
  try {
    const { protocol, host } = new URL(url);
    return protocol === `${APP_SCHEME}:` && host === APP_HOST;
  } catch {
    return false;
  }
}

/**
 * Serves the renderer from the Fastify application in memory, without opening a network port.
 * The service only trusts loopback hosts and origins, so the desktop origin is verified here
 * and then translated instead of loosening those checks for the web server.
 */
export function createProtocolHandler(service: Pick<FastifyInstance, 'inject'>) {
  return async (request: Request): Promise<Response> => {
    const origin = request.headers.get('origin');
    if (!isAppUrl(request.url) || (origin !== null && origin !== APP_ORIGIN))
      return Response.json({ error: 'Origin is not allowed.' }, { status: 403 });

    const headers = Object.fromEntries(request.headers);
    delete headers.origin;
    headers.host = 'localhost';

    const { pathname, search } = new URL(request.url);
    // Streamed to avoid a second in-memory copy. The interface refuses oversized files beforehand.
    const payload = request.body ? Readable.fromWeb(request.body as ReadableStream) : undefined;
    const response = await service
      .inject({
        method: request.method as InjectOptions['method'],
        url: `${pathname}${search}`,
        headers,
        ...(payload ? { payload } : {}),
      })
      .finally(() => payload?.destroy());

    const responseHeaders = new Headers();
    for (const [name, value] of Object.entries(response.headers)) {
      for (const item of Array.isArray(value) ? value : [value])
        if (item !== undefined) responseHeaders.append(name, String(item));
    }
    return new Response(
      BODYLESS_STATUSES.has(response.statusCode) ? null : new Uint8Array(response.rawPayload),
      { status: response.statusCode, headers: responseHeaders },
    );
  };
}
