import type { JsonValue } from './json.ts';
import type { Adapters, DatabaseReason, EntityStoreTx, Incoming, Ports, Principal } from './ports.ts';
import { heard, withRequestId } from './own-ports.ts';
import { isDatabaseRefused } from './ports.ts';
import { NONE, portsFor, scopeOf } from './scope.ts';

export type HttpMethod = 'GET' | 'POST';

/**
 * Who may call a route. It is a required field of every route, so a route without an auth policy
 * does not compile. A signed-in route that lists roles needs a caller holding at least one of them.
 */
export type RoutePolicy = { readonly access: 'authenticated'; readonly roles?: readonly string[] } | { readonly access: 'public'; readonly reason: string };

export interface RouteRequest {
  readonly params: Readonly<Record<string, string>>;
  /** The URL's query parameters. Each name comes once: the pipeline refuses a name given twice. */
  readonly query: Readonly<Record<string, string>>;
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

/** An operation's logic said no, for one of the reasons the operation lists; nothing was written. */
export function refused(reason: string): Reply {
  return reply(422, { error: 'refused', reason });
}

/** The reply to a signed-in caller who holds none of the roles a route needs. */
export function forbidden(roles: readonly string[]): Reply {
  const last = roles.at(-1) ?? '';
  const needs = roles.length === 1 ? `the role ${last}` : `one of the roles ${roles.slice(0, -1).join(', ')} or ${last}`;
  return reply(403, { error: 'forbidden', message: `This needs ${needs}.` });
}

/**
 * The reply that refuses `principal` a route with `policy`: 401 when they must sign in and have not,
 * 403 when they hold none of its roles. Undefined when they may call it.
 */
export function refusal(policy: RoutePolicy, principal: Principal | undefined): Reply | undefined {
  if (policy.access === 'public') {
    return undefined;
  }
  if (principal === undefined) {
    return reply(401, { error: 'unauthenticated', message: 'Sign in to call this route.' });
  }
  const needed = policy.roles ?? [];
  const held = principal.roles ?? [];
  return needed.length === 0 || needed.some((role) => held.includes(role)) ? undefined : forbidden(needed);
}

/** A link names no record of its entity that the caller can see. */
export function linkNotFound(field: string, entity: string, id: number): Reply {
  return reply(422, { error: 'link-not-found', field, entity, id, message: `No ${entity} has id ${id}.` });
}

const REFUSED_BECAUSE: Readonly<Record<DatabaseReason, string>> = {
  duplicate: 'Another record already holds a value this one must not share.',
  'missing-link': 'The record names a record that does not exist.',
  'still-linked': 'Other records still name this record.',
  invalid: 'The database refused a value of the record.',
};

/** The database refused the write for a rule of its own table, such as a unique index or a foreign key. */
export function databaseRefused(reason: DatabaseReason): Reply {
  return reply(409, { error: 'database-refused', reason, message: REFUSED_BECAUSE[reason] });
}

/** A field that links to a record: its name, the entity and table it links to, and the id it holds. */
export interface LinkTo {
  readonly field: string;
  readonly entity: string;
  readonly table: string;
  readonly id: number;
}

/**
 * The reply for the first link that names no record the caller can see, or undefined when every
 * one names a record. Run it in the transaction that writes the links, so the check and the
 * write see the same records.
 */
export async function missingLink(tx: EntityStoreTx, links: readonly LinkTo[]): Promise<Reply | undefined> {
  for (const link of links) {
    if ((await tx.get(link.table, link.id)) === undefined) {
      return linkNotFound(link.field, link.entity, link.id);
    }
  }
  return undefined;
}

export function internalError(): Reply {
  return reply(500, { error: 'internal', message: 'The service could not complete the request.' });
}

const MAX_BODY_BYTES = 1_000_000;

interface Match {
  readonly route: Route;
  readonly params: Readonly<Record<string, string>>;
}

function decoded(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

/** Matches a path against `/a/:b/c` patterns. A parameter that is not valid percent-encoding matches nothing. */
export function matchPath(pattern: string, path: string): Readonly<Record<string, string>> | undefined {
  const want = pattern.split('/');
  const got = path.split('/');
  if (want.length !== got.length) {
    return undefined;
  }
  const params: (readonly [string, string])[] = [];
  for (const [i, part] of want.entries()) {
    const actual = got[i] ?? '';
    if (part.startsWith(':')) {
      const value = actual.length === 0 ? undefined : decoded(actual);
      if (value === undefined) {
        return undefined;
      }
      params.push([part.slice(1), value]);
    } else if (part !== actual) {
      return undefined;
    }
  }
  return Object.fromEntries(params);
}

interface WrongMethod {
  readonly allowed: readonly string[];
}

function find(routes: readonly Route[], method: string, path: string): Match | WrongMethod | undefined {
  const allowed: string[] = [];
  for (const route of routes) {
    const params = matchPath(route.path, path);
    if (params !== undefined) {
      if (route.method === method) {
        return { route, params };
      }
      allowed.push(route.method);
    }
  }
  return allowed.length > 0 ? { allowed: [...new Set(allowed)].sort() } : undefined;
}

const HEADERS: Readonly<Record<string, string>> = {
  'content-type': 'application/json; charset=utf-8',
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
};

function respond(result: Reply, requestId: string, extra: Readonly<Record<string, string>> = {}): Response {
  return new Response(JSON.stringify(result.body), { status: result.status, headers: { ...HEADERS, ...extra, 'x-request-id': requestId } });
}

const TOO_LARGE = reply(413, { error: 'too-large', message: 'The request is too large.' });

/** The body's bytes, read no further than the limit: a client cannot make the service buffer more. */
async function limitedBytes(request: Request): Promise<Uint8Array | Reply> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_BODY_BYTES) {
    return TOO_LARGE;
  }
  if (request.body === null) {
    return new Uint8Array();
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    // A request body is a byte stream; the platform types its chunks as anything.
    const chunk: unknown = next.value;
    if (!(chunk instanceof Uint8Array)) {
      await reader.cancel();
      return invalid(['The request body could not be read.']);
    }
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return TOO_LARGE;
    }
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

async function readBody(request: Request): Promise<{ readonly body: JsonValue | undefined } | Reply> {
  if (request.method === 'GET') {
    return { body: undefined };
  }
  const bytes = await limitedBytes(request);
  if (!(bytes instanceof Uint8Array)) {
    return bytes;
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return invalid(['The request is not valid UTF-8.']);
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

/**
 * Converts a parsed JSON value to the typed form, without a cast. Every key stays an own field, so a
 * `__proto__` key is a field like any other (and is refused as unknown), never the prototype.
 */
export function toJson(value: unknown): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((v: unknown) => toJson(v));
  }
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJson(v)]));
  }
  return null;
}

/**
 * The URL's query parameters, by name. A name given twice is refused, so a route never reads one
 * of the values and silently drops the other.
 */
export function readQuery(url: URL): { readonly query: Readonly<Record<string, string>> } | Reply {
  const names = [...url.searchParams.keys()];
  const repeated = [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
  if (repeated.length > 0) {
    return invalid(repeated.map((name) => `"${name}" is given more than once.`));
  }
  return { query: Object.fromEntries(url.searchParams) };
}

async function handled(match: Match, request: Omit<RouteRequest, 'params'>, requestId: string, adapters: Adapters): Promise<Reply> {
  try {
    return await match.route.handle({ ...request, params: match.params });
  } catch (error) {
    const route = `${match.route.method} ${match.route.path}`;
    if (isDatabaseRefused(error)) {
      adapters.logger.warn('database-refused', { requestId, route, reason: error.reason, rule: error.rule ?? null, message: error.message });
      return databaseRefused(error.reason);
    }
    adapters.logger.error('handler-failed', { requestId, route, message: error instanceof Error ? error.message : String(error) });
    return internalError();
  }
}

export interface App {
  handle(request: Request): Promise<Response>;
}

/**
 * The handler for this caller: the matched route, made again over ports in the caller's scope, so
 * its store sees only what the caller may see.
 */
function forCaller(routes: (ports: Ports) => readonly Route[], adapters: Adapters, principal: Principal | undefined, method: string, path: string): Match | undefined {
  const match = find(routes(portsFor(adapters, scopeOf(principal))), method, path);
  return match === undefined || 'allowed' in match ? undefined : match;
}

/**
 * The request pipeline every generated service runs: the requests port's admission, route match,
 * the route's auth policy, body parsing and limits, the handler in the caller's scope, and a
 * generic error that never leaks internals. Hand-written and reviewed; never generated.
 */
export function buildApp(routes: (ports: Ports) => readonly Route[], adapters: Adapters): App {
  const table = routes(portsFor(adapters, NONE));
  return {
    async handle(request: Request): Promise<Response> {
      const requestId = adapters.random.id();
      const started = adapters.clock.now();
      const url = new URL(request.url);
      const match = find(table, request.method, url.pathname);
      const incoming: Incoming = {
        requestId,
        method: request.method,
        path: url.pathname,
        headers: request.headers,
        route: match === undefined || 'allowed' in match ? undefined : `${match.route.method} ${match.route.path}`,
      };
      let result: Reply | Response;
      let headers: Readonly<Record<string, string>> = {};
      let principal: Principal | undefined;
      try {
        const admitted = await adapters.requests.admit(incoming);
        if (admitted !== undefined) {
          result = admitted;
        } else if (match === undefined) {
          result = notFound('No such route.');
        } else if ('allowed' in match) {
          result = reply(405, { error: 'method-not-allowed', message: `${request.method} is not allowed here.` });
          headers = { allow: match.allowed.join(', ') };
        } else {
          principal = await adapters.auth.authenticate(request.headers.get('authorization') ?? undefined, incoming);
          const refused = refusal(match.route.policy, principal);
          if (refused !== undefined) {
            result = refused;
          } else {
            const read = await readBody(request);
            const query = readQuery(url);
            const scoped = forCaller(routes, adapters, principal, request.method, url.pathname);
            if ('status' in read) {
              result = read;
            } else if ('status' in query) {
              result = query;
            } else {
              result = scoped === undefined ? internalError() : await handled(scoped, { query: query.query, body: read.body, principal }, requestId, adapters);
            }
          }
        }
      } catch (error) {
        adapters.logger.error('request-failed', {
          requestId,
          method: request.method,
          path: url.pathname,
          message: error instanceof Error ? error.message : String(error),
        });
        result = internalError();
      }
      const ms = adapters.clock.now() - started;
      adapters.logger.info('request', { requestId, method: request.method, path: url.pathname, status: result.status, ms });
      heard(adapters, incoming, { status: result.status, ms, subject: principal?.subject });
      return result instanceof Response ? withRequestId(result, requestId) : respond(result, requestId, headers);
    },
  };
}
