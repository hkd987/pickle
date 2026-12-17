import type { JsonValue } from './json.ts';
import type { Ports, Principal } from './ports.ts';

export type HttpMethod = 'GET' | 'POST';

/**
 * Who may call a route. It is a required field of every route, so a route without an auth policy
 * does not compile.
 */
export type RoutePolicy = { readonly access: 'authenticated' } | { readonly access: 'public'; readonly reason: string };

export interface RouteRequest {
  readonly params: Readonly<Record<string, string>>;
  readonly body: JsonValue | undefined;
  readonly principal: Principal | undefined;
}

export interface Reply {
  readonly status: number;
  readonly body: JsonValue;
}

export interface Route {
  readonly method: HttpMethod;
  /** A path such as `/carts/:id/apply-coupon`. */
  readonly path: string;
  readonly policy: RoutePolicy;
  readonly handle: (request: RouteRequest) => Promise<Reply>;
}

export function reply(status: number, body: JsonValue): Reply {
  return { status, body };
}

export function invalid(problems: readonly string[]): Reply {
  return reply(400, { error: 'invalid-request', problems });
}

export function notFound(message: string): Reply {
  return reply(404, { error: 'not-found', message });
}

/** The request is well formed but breaks a rule's precondition (an `Assumes:` line). */
export function preconditionFailed(unmet: readonly string[]): Reply {
  return reply(422, { error: 'precondition-failed', unmet });
}

export function transitionNotAllowed(field: string, from: string, to: string): Reply {
  return reply(409, { error: 'transition-not-allowed', field, from, to });
}

export function internalError(): Reply {
  return reply(500, { error: 'internal', message: 'The service could not complete the request.' });
}

const MAX_BODY_BYTES = 1_000_000;

interface Match {
  readonly route: Route;
  readonly params: Readonly<Record<string, string>>;
}

/** Matches a path against `/a/:b/c` patterns. */
export function matchPath(pattern: string, path: string): Readonly<Record<string, string>> | undefined {
  const want = pattern.split('/');
  const got = path.split('/');
  if (want.length !== got.length) {
    return undefined;
  }
  const params: Record<string, string> = {};
  for (const [i, part] of want.entries()) {
    const actual = got[i] ?? '';
    if (part.startsWith(':')) {
      if (actual.length === 0) {
        return undefined;
      }
      params[part.slice(1)] = decodeURIComponent(actual);
    } else if (part !== actual) {
      return undefined;
    }
  }
  return params;
}

function find(routes: readonly Route[], method: string, path: string): Match | 'wrong-method' | undefined {
  let pathMatched = false;
  for (const route of routes) {
    const params = matchPath(route.path, path);
    if (params !== undefined) {
      if (route.method === method) {
        return { route, params };
      }
      pathMatched = true;
    }
  }
  return pathMatched ? 'wrong-method' : undefined;
}

const HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'application/json; charset=utf-8',
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};

function respond(result: Reply, requestId: string): Response {
  return new Response(JSON.stringify(result.body), { status: result.status, headers: { ...HEADERS, 'x-request-id': requestId } });
}

async function readBody(request: Request): Promise<{ readonly body: JsonValue | undefined } | Reply> {
  if (request.method === 'GET') {
    return { body: undefined };
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return reply(413, { error: 'too-large', message: 'The request is too large.' });
  }
  if (text.trim().length === 0) {
    return { body: {} };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return { body: toJson(parsed) };
  } catch {
    return invalid(['The request is not valid JSON.']);
  }
}

/** Converts a parsed JSON value to the typed form, without a cast. */
export function toJson(value: unknown): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((v: unknown) => toJson(v));
  }
  if (typeof value === 'object') {
    const out: Record<string, JsonValue> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = toJson(v);
    }
    return out;
  }
  return null;
}

export interface App {
  handle(request: Request): Promise<Response>;
}

/**
 * The request pipeline every generated service runs: route match, the route's auth policy, body
 * parsing and limits, the handler, and a generic error that never leaks internals. Hand-written and
 * reviewed; never generated.
 */
export function buildApp(routes: readonly Route[], ports: Ports): App {
  return {
    async handle(request: Request): Promise<Response> {
      const requestId = ports.random.id();
      const started = ports.clock.now();
      const url = new URL(request.url);
      const match = find(routes, request.method, url.pathname);
      let result: Reply;
      if (match === undefined) {
        result = notFound('No such route.');
      } else if (match === 'wrong-method') {
        result = reply(405, { error: 'method-not-allowed', message: `${request.method} is not allowed here.` });
      } else {
        const principal = ports.auth.authenticate(request.headers.get('authorization') ?? undefined);
        if (match.route.policy.access === 'authenticated' && principal === undefined) {
          result = reply(401, { error: 'unauthenticated', message: 'Sign in to call this route.' });
        } else {
          const read = await readBody(request);
          if ('status' in read) {
            result = read;
          } else {
            try {
              result = await match.route.handle({ params: match.params, body: read.body, principal });
            } catch (error) {
              ports.logger.error('handler-failed', {
                requestId,
                route: `${match.route.method} ${match.route.path}`,
                message: error instanceof Error ? error.message : String(error),
              });
              result = internalError();
            }
          }
        }
      }
      ports.logger.info('request', {
        requestId,
        method: request.method,
        path: url.pathname,
        status: result.status,
        ms: ports.clock.now() - started,
      });
      return respond(result, requestId);
    },
  };
}
