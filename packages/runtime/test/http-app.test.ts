import { describe, expect, test } from 'bun:test';
import type { RouteRequest, Route } from '../src/http.ts';
import { buildApp, reply } from '../src/http.ts';
import type { Adapters, LogFields, Ports, Principal } from '../src/ports.ts';
import { ADMIT_ALL, NO_EVENTS } from '../src/own-ports.ts';
import { memoryStore } from './memory-store.ts';

interface LogLine {
  readonly level: 'info' | 'warn' | 'error';
  readonly event: string;
  readonly fields: LogFields | undefined;
}

interface Harness {
  readonly ports: Adapters;
  readonly logs: LogLine[];
  readonly seen: RouteRequest[];
}

function notUsed(): Promise<never> {
  return Promise.reject(new Error('not used by these tests'));
}

/** The callers the test tokens name: alice holds no role, the others the roles their names say. */
const PRINCIPALS: Readonly<Record<string, Principal>> = {
  'Bearer good': { subject: 'alice' },
  'Bearer lead': { subject: 'lena', roles: ['lead'] },
  'Bearer member': { subject: 'max', roles: ['member'] },
  'Bearer both': { subject: 'bea', roles: ['member', 'lead'] },
  'Bearer none': { subject: 'nia', roles: [] },
  'Bearer other': { subject: 'oz', roles: ['admin', 'Lead'] },
};

/** Ports for the pipeline alone: a stepping clock, counted request ids, test tokens and a log recorder. */
function harness(): Harness {
  const logs: LogLine[] = [];
  let time = 1_000;
  let ids = 0;
  const ports: Adapters = {
    store: { migrate: notUsed, transaction: notUsed, close: notUsed },
    auth: { authenticate: (header) => Promise.resolve(header === undefined ? undefined : PRINCIPALS[header]) },
    logger: {
      info: (event, fields) => logs.push({ level: 'info', event, fields }),
      warn: (event, fields) => logs.push({ level: 'warn', event, fields }),
      error: (event, fields) => logs.push({ level: 'error', event, fields }),
    },
    secrets: { get: () => undefined },
    clock: {
      now: () => {
        time += 7;
        return time;
      },
    },
    random: { id: () => `req-${String(++ids)}` },
    http: { listen: notUsed },
    requests: ADMIT_ALL,
    events: NO_EVENTS,
  };
  return { ports, logs, seen: [] };
}

function routes(seen: RouteRequest[]): readonly Route[] {
  const record = (request: RouteRequest) => {
    seen.push(request);
    return Promise.resolve(reply(200, { params: request.params, body: request.body ?? null, subject: request.principal?.subject ?? null }));
  };
  return [
    { method: 'GET', path: '/items/:id', policy: { access: 'public', reason: 'catalog' }, handle: record },
    { method: 'POST', path: '/items', policy: { access: 'authenticated' }, handle: record },
    { method: 'POST', path: '/projects', policy: { access: 'authenticated', roles: ['lead'] }, handle: record },
    { method: 'POST', path: '/tasks/:id/status', policy: { access: 'authenticated', roles: ['lead', 'member'] }, handle: record },
    { method: 'POST', path: '/three', policy: { access: 'authenticated', roles: ['a', 'b', 'c'] }, handle: record },
    { method: 'POST', path: '/anyone', policy: { access: 'authenticated', roles: [] }, handle: record },
    { method: 'GET', path: '/items', policy: { access: 'public', reason: 'catalog' }, handle: () => Promise.resolve(reply(200, ['listed'])) },
    { method: 'POST', path: '/echo', policy: { access: 'public', reason: 'test' }, handle: record },
    { method: 'POST', path: '/created', policy: { access: 'public', reason: 'test' }, handle: () => Promise.resolve(reply(201, { id: 9 })) },
    { method: 'POST', path: '/boom', policy: { access: 'public', reason: 'test' }, handle: () => Promise.reject(new Error('db exploded at /var/secret')) },
    {
      method: 'POST',
      path: '/throws-text',
      policy: { access: 'public', reason: 'test' },
      handle: () => {
        const thrown: unknown = 'plain failure';
        throw thrown;
      },
    },
  ];
}

async function call(h: Harness, method: string, path: string, init: { body?: string; authorization?: string } = {}) {
  const headers: Record<string, string> = init.authorization === undefined ? {} : { authorization: init.authorization };
  const request = new Request(`http://localhost${path}`, init.body === undefined ? { method, headers } : { method, headers, body: init.body });
  const response = await buildApp(() => routes(h.seen), h.ports).handle(request);
  const body: unknown = await response.json();
  return { status: response.status, headers: response.headers, body };
}

describe('routing', () => {
  test('a GET route gets decoded params and no body', async () => {
    const h = harness();
    const result = await call(h, 'GET', '/items/a%20b?ignored=1');
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ params: { id: 'a b' }, body: null, subject: null });
    expect(h.seen[0]?.body).toBeUndefined();
    expect(h.seen[0]?.query).toEqual({ ignored: '1' });
  });

  test('a route gets the query parameters, decoded, by name', async () => {
    const h = harness();
    expect((await call(h, 'GET', '/items/1?limit=2&after=40&note=a%20b&empty=')).status).toBe(200);
    expect(h.seen[0]?.query).toEqual({ limit: '2', after: '40', note: 'a b', empty: '' });
    expect((await call(h, 'GET', '/items/1')).status).toBe(200);
    expect(h.seen[1]?.query).toEqual({});
  });

  test('a query parameter given twice answers 400 and the route never runs', async () => {
    const h = harness();
    const result = await call(h, 'GET', '/items/1?limit=1&after=2&limit=3&after=2');
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ error: 'invalid-request', problems: ['"limit" is given more than once.', '"after" is given more than once.'] });
    expect(h.seen).toEqual([]);
  });

  test('a query parameter named __proto__ is a name like any other, never the prototype', async () => {
    const h = harness();
    expect((await call(h, 'GET', '/items/1?__proto__=x')).status).toBe(200);
    const query = h.seen[0]?.query ?? {};
    expect(Object.keys(query)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(query)).toBe(Object.prototype);
  });

  test('two routes may share a path with different methods', async () => {
    const h = harness();
    expect((await call(h, 'GET', '/items')).body).toEqual(['listed']);
    expect((await call(h, 'POST', '/items', { authorization: 'Bearer good', body: '{}' })).status).toBe(200);
  });

  test('an unknown path is a 404', async () => {
    const h = harness();
    const result = await call(h, 'GET', '/nothing/here');
    expect(result.status).toBe(404);
    expect(result.body).toEqual({ error: 'not-found', message: 'No such route.' });
  });

  test('a known path with an extra segment is a 404, not a 405', async () => {
    expect((await call(harness(), 'POST', '/items/1/extra', { body: '{}' })).status).toBe(404);
  });

  test('a known path with the wrong method is a 405 naming the method', async () => {
    const h = harness();
    const result = await call(h, 'DELETE', '/items/3');
    expect(result.status).toBe(405);
    expect(result.body).toEqual({ error: 'method-not-allowed', message: 'DELETE is not allowed here.' });
    expect(h.seen).toHaveLength(0);
  });

  test('the handler status and body pass through', async () => {
    const result = await call(harness(), 'POST', '/created');
    expect(result.status).toBe(201);
    expect(result.body).toEqual({ id: 9 });
  });
});

describe('auth policy', () => {
  test('an authenticated route refuses a caller with no credentials', async () => {
    const h = harness();
    const result = await call(h, 'POST', '/items', { body: '{"name":"x"}' });
    expect(result.status).toBe(401);
    expect(result.body).toEqual({ error: 'unauthenticated', message: 'Sign in to call this route.' });
    expect(h.seen).toHaveLength(0);
  });

  test('an authenticated route refuses a wrong token', async () => {
    expect((await call(harness(), 'POST', '/items', { authorization: 'Bearer bad', body: '{}' })).status).toBe(401);
  });

  test('auth is checked before the body is parsed', async () => {
    expect((await call(harness(), 'POST', '/items', { body: '{not json' })).status).toBe(401);
  });

  test('an authenticated route passes the principal to the handler', async () => {
    const result = await call(harness(), 'POST', '/items', { authorization: 'Bearer good', body: '{"name":"x"}' });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ params: {}, body: { name: 'x' }, subject: 'alice' });
  });

  test('a public route serves anonymous callers and still names a signed-in one', async () => {
    expect((await call(harness(), 'POST', '/echo', { body: '{}' })).body).toEqual({ params: {}, body: {}, subject: null });
    expect((await call(harness(), 'POST', '/echo', { body: '{}', authorization: 'Bearer good' })).body).toEqual({ params: {}, body: {}, subject: 'alice' });
  });
});

describe('roles', () => {
  test('a route that needs a role serves a caller holding it, or any one of its roles', async () => {
    for (const token of ['lead', 'both']) {
      expect((await call(harness(), 'POST', '/projects', { authorization: `Bearer ${token}`, body: '{}' })).status).toBe(200);
    }
    for (const token of ['lead', 'member', 'both']) {
      expect((await call(harness(), 'POST', '/tasks/1/status', { authorization: `Bearer ${token}`, body: '{}' })).status).toBe(200);
    }
  });

  test('a signed-in caller without the role is refused with 403, and the handler never runs', async () => {
    for (const token of ['member', 'good', 'none', 'other']) {
      const h = harness();
      const result = await call(h, 'POST', '/projects', { authorization: `Bearer ${token}`, body: '{"name":"x"}' });
      expect(result).toMatchObject({ status: 403, body: { error: 'forbidden', message: 'This needs the role lead.' } });
      expect(h.seen).toHaveLength(0);
    }
  });

  test('the refusal names every role that would do', async () => {
    expect((await call(harness(), 'POST', '/tasks/1/status', { authorization: 'Bearer good', body: '{}' })).body).toEqual({ error: 'forbidden', message: 'This needs one of the roles lead or member.' });
    expect((await call(harness(), 'POST', '/three', { authorization: 'Bearer lead', body: '{}' })).body).toEqual({ error: 'forbidden', message: 'This needs one of the roles a, b or c.' });
  });

  test('a caller who has not signed in gets 401 before roles are looked at, and roles come before the body', async () => {
    expect((await call(harness(), 'POST', '/projects', { body: '{}' })).status).toBe(401);
    expect((await call(harness(), 'POST', '/projects', { authorization: 'Bearer bad', body: '{}' })).status).toBe(401);
    expect((await call(harness(), 'POST', '/projects', { authorization: 'Bearer member', body: '{not json' })).status).toBe(403);
  });

  test('a route with an empty list of roles needs only a sign-in', async () => {
    expect((await call(harness(), 'POST', '/anyone', { authorization: 'Bearer good', body: '{}' })).status).toBe(200);
    expect((await call(harness(), 'POST', '/anyone', { body: '{}' })).status).toBe(401);
  });
});

describe('request bodies', () => {
  test('an empty or blank body reads as an empty object', async () => {
    expect((await call(harness(), 'POST', '/echo')).body).toEqual({ params: {}, body: {}, subject: null });
    expect((await call(harness(), 'POST', '/echo', { body: '  \n ' })).body).toEqual({ params: {}, body: {}, subject: null });
  });

  test('any JSON value is passed through, not only objects', async () => {
    expect((await call(harness(), 'POST', '/echo', { body: '[1,"a",null]' })).body).toEqual({ params: {}, body: [1, 'a', null], subject: null });
  });

  test('a body that is not JSON is a 400 and the handler is not called', async () => {
    const h = harness();
    const result = await call(h, 'POST', '/echo', { body: '{"a":' });
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ error: 'invalid-request', problems: ['The request is not valid JSON.'] });
    expect(h.seen).toHaveLength(0);
  });

  test('a body of exactly 1 MB is accepted', async () => {
    const text = `"${'a'.repeat(1_000_000 - 2)}"`;
    const h = harness();
    expect((await call(h, 'POST', '/echo', { body: text })).status).toBe(200);
    expect(h.seen[0]?.body).toHaveLength(1_000_000 - 2);
  });

  test('a body over 1 MB is a 413 and the handler is not called', async () => {
    const h = harness();
    const result = await call(h, 'POST', '/echo', { body: `"${'a'.repeat(1_000_000)}"` });
    expect(result.status).toBe(413);
    expect(result.body).toEqual({ error: 'too-large', message: 'The request is too large.' });
    expect(h.seen).toHaveLength(0);
  });
});

describe('failures', () => {
  test('a handler that throws gives a generic 500 that leaks nothing', async () => {
    const h = harness();
    const result = await call(h, 'POST', '/boom');
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ error: 'internal', message: 'The service could not complete the request.' });
    expect(JSON.stringify(result.body)).not.toContain('secret');
    expect(h.logs.filter((l) => l.level === 'error')).toEqual([
      { level: 'error', event: 'handler-failed', fields: { requestId: 'req-1', route: 'POST /boom', message: 'db exploded at /var/secret' } },
    ]);
  });

  test('a thrown value that is not an Error is logged as text', async () => {
    const h = harness();
    expect((await call(h, 'POST', '/throws-text')).status).toBe(500);
    expect(h.logs.find((l) => l.event === 'handler-failed')?.fields?.['message']).toBe('plain failure');
  });
});

describe('response hygiene', () => {
  test('every reply carries the security headers and its request id', async () => {
    const h = harness();
    for (const [method, path] of [
      ['GET', '/items/1'],
      ['GET', '/missing'],
      ['POST', '/boom'],
    ] as const) {
      const { headers } = await call(h, method, path);
      expect(headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('cache-control')).toBe('no-store');
      expect(headers.get('referrer-policy')).toBe('no-referrer');
      expect(headers.get('x-request-id')).toMatch(/^req-\d+$/u);
    }
  });

  test('each request is logged once with its id, method, path, status and duration', async () => {
    const h = harness();
    await call(h, 'GET', '/items/5?q=1');
    await call(h, 'PUT', '/items/5');
    const requests = h.logs.filter((l) => l.event === 'request');
    expect(requests).toEqual([
      { level: 'info', event: 'request', fields: { requestId: 'req-1', method: 'GET', path: '/items/5', status: 200, ms: 7 } },
      { level: 'info', event: 'request', fields: { requestId: 'req-2', method: 'PUT', path: '/items/5', status: 405, ms: 7 } },
    ]);
  });
});

describe('scope', () => {
  /** A handler that writes a note and reads back every note its store can see. */
  const noting = (ports: Ports): readonly Route[] => {
    const handle = async (): Promise<ReturnType<typeof reply>> => {
      await ports.store.insert('note', {}).catch(() => 0);
      return reply(200, (await ports.store.list('note', 10)).map((r) => r['id'] ?? null));
    };
    return [
      { method: 'POST', path: '/mine', policy: { access: 'authenticated' }, handle },
      { method: 'POST', path: '/open', policy: { access: 'public', reason: 'test' }, handle },
    ];
  };

  async function app() {
    const store = memoryStore();
    await store.migrate([{ name: 'note', owned: true, columns: [] }]);
    const h = harness();
    const tokens: Readonly<Record<string, string>> = { 'Bearer good': 'alice', 'Bearer other': 'bob' };
    const adapters: Adapters = { ...h.ports, store, auth: { authenticate: (header) => Promise.resolve(header === undefined || tokens[header] === undefined ? undefined : { subject: tokens[header] }) } };
    const built = buildApp(noting, adapters);
    const post = async (path: string, authorization?: string): Promise<unknown> => {
      const response = await built.handle(new Request(`http://localhost${path}`, { method: 'POST', headers: authorization === undefined ? {} : { authorization } }));
      return response.json();
    };
    return { store, post };
  }

  test("each handler's store is in its caller's scope: a caller sees only their own records", async () => {
    const { store, post } = await app();
    expect(await post('/mine', 'Bearer good')).toEqual([1]);
    expect(await post('/mine', 'Bearer other')).toEqual([2]);
    expect(await post('/mine', 'Bearer good')).toEqual([1, 3]);
    expect(store.rows('note').map((r) => r['owner'])).toEqual(['alice', 'bob', 'alice']);
  });

  test('on a public route, nobody signed in sees no owned record and creates none, while a signed-in caller is still themselves', async () => {
    const { store, post } = await app();
    await post('/mine', 'Bearer good');
    expect(await post('/open')).toEqual([]);
    expect(await post('/open', 'Bearer good')).toEqual([1, 2]);
    expect(store.rows('note')).toHaveLength(2);
  });
});
