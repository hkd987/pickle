// Limits how many requests each caller may send in a window, counted in Redis so that every copy
// of the service shares one count. A caller over the limit gets 429 with Retry-After, before the
// service signs them in or reads their request. A caller is their credential's SHA-256, or else
// the address the proxy in front gives in X-Forwarded-For. When Redis cannot be reached, requests
// are let through and the service logs that it is not limiting them: a limit is not worth an
// outage. A Redis that does not answer within a quarter of a second counts as away. Uses Bun's
// own Redis client, and reconnects when Redis is back.
//
// Settings: REDIS_URL (default redis://127.0.0.1:6379), RATE_LIMIT, the requests a caller may send
// in a window (default 100), RATE_WINDOW_SECONDS (default 60), and RATE_LIMIT_TIMEOUT_MS, how
// long to wait for Redis (default 250).
import type { Adapters, Incoming, Requests, Settings } from '@pickle/runtime';
import { RedisClient } from 'bun';

function callerOf(request: Incoming): string {
  const credential = request.headers.get('authorization') ?? request.headers.get('x-api-key') ?? request.headers.get('cookie');
  if (credential !== null) {
    return `key:${new Bun.CryptoHasher('sha256').update(credential).digest('hex')}`;
  }
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded === undefined || forwarded.length === 0 ? 'anonymous' : `ip:${forwarded}`;
}

export async function requests(settings: Settings, bound: Adapters): Promise<Requests> {
  // Commands fail at once while Redis is away, instead of waiting in a queue for it to come back.
  const redis = new RedisClient(settings['REDIS_URL'] ?? 'redis://127.0.0.1:6379', { enableOfflineQueue: false, connectionTimeout: 1000 });
  const limit = Number(settings['RATE_LIMIT'] ?? '100');
  const window = Number(settings['RATE_WINDOW_SECONDS'] ?? '60');
  const waitMs = Number(settings['RATE_LIMIT_TIMEOUT_MS'] ?? '250');
  let reconnecting = 0;

  /** A Redis command, given up after waitMs: a Redis that hangs must not hang the service. */
  const within = async <T>(work: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Redis did not answer within ${waitMs} ms`)), waitMs);
    });
    try {
      return await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  };

  // Connected before the first request, which would otherwise find the client still connecting. A
  // Redis that is away now only means the service starts without limiting, and says so.
  try {
    await within(redis.connect());
  } catch (error) {
    bound.logger.warn('rate-limit-unavailable', { message: error instanceof Error ? error.message : String(error) });
  }

  /** Once the client has given up on Redis, tries again at most once a second, so limiting resumes. */
  const reconnect = (): void => {
    if (!redis.connected && bound.clock.now() - reconnecting > 1000) {
      reconnecting = bound.clock.now();
      redis.connect().catch(() => undefined);
    }
  };

  return {
    async admit(request) {
      const slot = Math.floor(bound.clock.now() / 1000 / window);
      const key = `pickle:rate:${callerOf(request)}:${slot}`;
      try {
        const count = await within(redis.incr(key));
        if (count === 1) {
          await within(redis.expire(key, window));
        }
        if (count <= limit) {
          return undefined;
        }
      } catch (error) {
        reconnect();
        bound.logger.warn('rate-limit-unavailable', { requestId: request.requestId, message: error instanceof Error ? error.message : String(error) });
        return undefined;
      }
      const retry = (slot + 1) * window - Math.floor(bound.clock.now() / 1000);
      return Response.json(
        { error: 'rate-limited', message: `Too many requests: at most ${limit} each ${window} seconds.` },
        { status: 429, headers: { 'retry-after': String(Math.max(1, retry)), 'x-request-id': request.requestId } },
      );
    },
    done: () => undefined,
  };
}
