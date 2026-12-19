// The ports a project's own modules bind (ADR 8, port contract 4): the requests port hears every
// request and may answer one first, sign-in sees the whole request, and the events port hears each
// transaction's changes once they are kept.
import { describe, expect, test } from 'bun:test';
import type { Route } from '../src/http.ts';
import { buildApp, internalError, reply } from '../src/http.ts';
import { ADMIT_ALL, NO_EVENTS, publishingStore } from '../src/own-ports.ts';
import { runMain } from '../src/main.ts';
import type { Adapters, Events, Incoming, LogFields, RecordChange, RequestOutcome, Requests } from '../src/ports.ts';
import { ALL } from '../src/scope.ts';
import { memoryStore } from './memory-store.ts';

interface Logged {
  readonly event: string;
  readonly fields: LogFields | undefined;
}

function adapters(logs: Logged[], over: Partial<Adapters> = {}): Adapters {
  const log = (event: string, fields?: LogFields): void => {
    logs.push({ event, fields });
  };
  let time = 0;
  return {
    store: memoryStore(),
    auth: { authenticate: (header) => Promise.resolve(header === 'Bearer t' ? { subject: 'sam' } : undefined) },
    logger: { info: log, warn: log, error: log },
    secrets: { get: () => undefined },
    clock: {
      now: () => {
        time += 5;
        return time;
      },
    },
    random: { id: () => 'req-1' },
    http: { listen: () => Promise.reject(new Error('not used')) },
    requests: ADMIT_ALL,
    events: NO_EVENTS,
    ...over,
  };
}

const ROUTES: readonly Route[] = [
  { method: 'GET', path: '/items/:id', policy: { access: 'authenticated' }, handle: (r) => Promise.resolve(reply(200, { id: r.params['id'] ?? '' })) },
  { method: 'GET', path: '/health', policy: { access: 'public', reason: 'probes' }, handle: () => Promise.resolve(reply(200, 'ok')) },
];

/** A requests port that keeps what it hears, and answers with `answer` when it is given one. */
function hearing(answer?: (request: Incoming) => Response | undefined): Requests & { readonly heard: [Incoming, RequestOutcome][]; readonly asked: Incoming[] } {
  const heard: [Incoming, RequestOutcome][] = [];
  const asked: Incoming[] = [];
  return {
    heard,
    asked,
    admit: (request) => {
      asked.push(request);
      return Promise.resolve(answer?.(request));
    },
    done: (request, outcome) => {
      heard.push([request, outcome]);
    },
  };
}

describe('the requests port', () => {
  test('hears each request with its route, status, time and caller once it is answered', async () => {
    const requests = hearing();
    const app = buildApp(() => ROUTES, adapters([], { requests }));
    const response = await app.handle(new Request('http://x/items/7?full=1', { headers: { authorization: 'Bearer t', 'x-trace': 'abc' } }));
    expect(response.status).toBe(200);
    expect(requests.heard).toHaveLength(1);
    const [request, outcome] = requests.heard[0] ?? [];
    expect(request?.route).toBe('GET /items/:id');
    expect(request?.path).toBe('/items/7');
    expect(request?.method).toBe('GET');
    expect(request?.requestId).toBe('req-1');
    expect(request?.headers.get('x-trace')).toBe('abc');
    expect(outcome).toEqual({ status: 200, ms: 5, subject: 'sam' });
  });

  test('hears a request no route matches, with no route and no caller', async () => {
    const requests = hearing();
    const app = buildApp(() => ROUTES, adapters([], { requests }));
    expect((await app.handle(new Request('http://x/nowhere', { headers: { authorization: 'Bearer t' } }))).status).toBe(404);
    expect(requests.heard.map(([r, o]) => [r.route, o.status, o.subject])).toEqual([[undefined, 404, undefined]]);
  });

  test('a response from admit answers the request in place of the service, with the request id', async () => {
    let handled = 0;
    const counted: Route[] = [{ method: 'GET', path: '/health', policy: { access: 'public', reason: 'probes' }, handle: () => Promise.resolve(reply(200, handled++)) }];
    const requests = hearing(() => new Response('slow down', { status: 429, headers: { 'retry-after': '1' } }));
    const app = buildApp(() => counted, adapters([], { requests }));
    const response = await app.handle(new Request('http://x/health'));
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('1');
    expect(response.headers.get('x-request-id')).toBe('req-1');
    expect(await response.text()).toBe('slow down');
    expect(handled).toBe(0);
    expect(requests.heard.map(([r, o]) => [r.route, o.status])).toEqual([['GET /health', 429]]);
  });

  test('admit runs before sign-in: a refused caller is never authenticated', async () => {
    let signIns = 0;
    const auth = {
      authenticate: () => {
        signIns += 1;
        return Promise.resolve({ subject: 'sam' });
      },
    };
    const app = buildApp(() => ROUTES, adapters([], { auth, requests: hearing(() => new Response(null, { status: 403 })) }));
    expect((await app.handle(new Request('http://x/items/1'))).status).toBe(403);
    expect(signIns).toBe(0);
  });

  test('when admit throws, the request is answered 500 and the reason is logged', async () => {
    const logs: Logged[] = [];
    const requests: Requests = { admit: () => Promise.reject(new Error('redis is down')), done: () => undefined };
    const response = await buildApp(() => ROUTES, adapters(logs, { requests })).handle(new Request('http://x/health'));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(internalError().body);
    expect(logs.find((l) => l.event === 'request-failed')?.fields?.['message']).toBe('redis is down');
  });

  test.each([
    ['throws', (): void => {
      throw new Error('metrics full');
    }],
    ['rejects', (): Promise<void> => Promise.reject(new Error('metrics full'))],
  ])('when done %s, the caller still gets the answer and the reason is logged', async (_, done) => {
    const logs: Logged[] = [];
    const response = await buildApp(() => ROUTES, adapters(logs, { requests: { admit: () => Promise.resolve(undefined), done } })).handle(new Request('http://x/health'));
    expect(response.status).toBe(200);
    await Bun.sleep(0);
    expect(logs.filter((l) => l.event === 'requests-failed').map((l) => l.fields)).toEqual([{ requestId: 'req-1', message: 'metrics full' }]);
  });
});

describe('sign-in', () => {
  test('is given the whole request, so a module can read another header', async () => {
    const seen: (Incoming | undefined)[] = [];
    const auth = {
      authenticate: (_authorization: string | undefined, request?: Incoming) => {
        seen.push(request);
        return Promise.resolve(request?.headers.get('x-api-key') === 'k-1' ? { subject: 'robot' } : undefined);
      },
    };
    const app = buildApp(() => ROUTES, adapters([], { auth }));
    expect((await app.handle(new Request('http://x/items/3', { headers: { 'x-api-key': 'k-1' } }))).status).toBe(200);
    expect((await app.handle(new Request('http://x/items/3', { headers: { 'x-api-key': 'nope' } }))).status).toBe(401);
    expect(seen.map((r) => [r?.method, r?.path, r?.route])).toEqual([
      ['GET', '/items/3', 'GET /items/:id'],
      ['GET', '/items/3', 'GET /items/:id'],
    ]);
  });
});

describe('the events port', () => {
  async function store(events: Events, logs: Logged[] = []) {
    const inner = memoryStore();
    await inner.migrate([
      { name: 'note', owned: true, columns: [{ name: 'text', kind: 'text', initial: '' }] },
      { name: 'tag', columns: [{ name: 'label', kind: 'text', initial: '' }] },
      { name: 'pickle_queue', columns: [{ name: 'job', kind: 'text', initial: '' }] },
    ]);
    return publishingStore(inner, ['note', 'tag'], events, { info: () => undefined, warn: () => undefined, error: (event, fields) => logs.push({ event, fields }) });
  }

  function keeping(): Events & { readonly batches: (readonly RecordChange[])[] } {
    const batches: (readonly RecordChange[])[] = [];
    return {
      batches,
      committed: (changes) => {
        batches.push(changes);
        return Promise.resolve();
      },
    };
  }

  test("hears a transaction's changes once it commits, with the subject they were made for", async () => {
    const events = keeping();
    const s = await store(events);
    await s.transaction({ kind: 'owner', subject: 'ann' }, async (tx) => {
      const id = await tx.insert('note', { text: 'a' });
      await tx.update('note', id, { text: 'b' });
      await tx.insert('tag', { label: 'x' });
      await tx.remove('tag', 1);
    });
    expect(events.batches).toEqual([
      [
        { table: 'note', id: 1, change: 'created', values: { text: 'a' }, subject: 'ann' },
        { table: 'note', id: 1, change: 'updated', values: { text: 'b' }, subject: 'ann' },
        { table: 'tag', id: 1, change: 'created', values: { label: 'x' }, subject: 'ann' },
        { table: 'tag', id: 1, change: 'removed', values: {}, subject: 'ann' },
      ],
    ]);
  });

  test('hears nothing of a transaction that fails, of a change that found no record, or of a table not in the shape', async () => {
    const events = keeping();
    const s = await store(events);
    const failed = s.transaction(ALL, async (tx) => {
      await tx.insert('tag', { label: 'lost' });
      throw new Error('boom');
    });
    await expect(failed).rejects.toThrow('boom');
    await s.transaction(ALL, async (tx) => {
      expect(await tx.update('tag', 99, { label: 'y' })).toBe(false);
      expect(await tx.remove('tag', 99)).toBe(false);
      await tx.insert('pickle_queue', { job: 'mail' });
    });
    expect(events.batches).toEqual([]);
  });

  test('a job acting for each owner in turn makes each change for that owner', async () => {
    const events = keeping();
    const s = await store(events);
    await s.transaction(ALL, async (tx) => {
      await tx.insert('tag', { label: 'all' });
      await tx.actAs({ kind: 'owner', subject: 'bo' });
      await tx.insert('note', { text: 'for bo' });
      await tx.actAs({ kind: 'none' });
      await tx.insert('tag', { label: 'none' });
    });
    expect((events.batches[0] ?? []).map((c) => [c.table, c.subject])).toEqual([
      ['tag', undefined],
      ['note', 'bo'],
      ['tag', undefined],
    ]);
  });

  test('when the events port fails, the changes are still kept and the reason is logged', async () => {
    const logs: Logged[] = [];
    const s = await store({ committed: () => Promise.reject(new Error('nats is down')) }, logs);
    expect(await s.transaction(ALL, (tx) => tx.insert('tag', { label: 'kept' }))).toBe(1);
    expect(await s.transaction(ALL, (tx) => tx.get('tag', 1))).toEqual({ id: 1, label: 'kept' });
    expect(logs).toEqual([{ event: 'events-failed', fields: { changes: 1, message: 'nats is down' } }]);
  });
});

describe('binding', () => {
  test('waits for a binding that takes time, then serves', async () => {
    const logs: Logged[] = [];
    let listened = false;
    const code = await runMain({
      name: 'shop',
      version: '1',
      argv: ['serve', '--port', '0'],
      settings: {},
      bind: async () => {
        await Bun.sleep(5);
        return adapters(logs, {
          http: {
            listen: (_handler, port) => {
              listened = true;
              return Promise.resolve({ port, stop: () => Promise.resolve() });
            },
          },
        });
      },
      routes: () => ROUTES,
      commands: () => [],
      tables: [],
      jobs: [],
      out: () => undefined,
    });
    expect(code).toBe(0);
    expect(listened).toBe(true);
  });

  test('a binding that fails stops the service before it starts, with the reason', async () => {
    const out: string[] = [];
    const code = await runMain({
      name: 'shop',
      version: '1',
      argv: ['serve'],
      settings: {},
      bind: () => Promise.reject(new Error('Vault answered 403 for secret/data/shop.')),
      routes: () => ROUTES,
      commands: () => [],
      tables: [],
      jobs: [],
      out: (text) => out.push(text),
    });
    expect(code).toBe(2);
    expect(out.join('')).toBe('Vault answered 403 for secret/data/shop.\n');
  });

  test('the store a service runs tells the events port about the shape tables only', async () => {
    const events: RecordChange[] = [];
    let handler: ((request: Request) => Promise<Response>) | undefined;
    const created: Route[] = [
      {
        method: 'POST',
        path: '/tags',
        policy: { access: 'public', reason: 'test' },
        handle: () => Promise.resolve(reply(201, null)),
      },
    ];
    const base = adapters([], {
      events: {
        committed: (changes) => {
          events.push(...changes);
          return Promise.resolve();
        },
      },
      http: {
        listen: (h, port) => {
          handler = h;
          return Promise.resolve({ port, stop: () => Promise.resolve() });
        },
      },
    });
    await runMain({
      name: 'shop',
      version: '1',
      argv: ['serve', '--port', '0'],
      settings: {},
      bind: () => Promise.resolve(base),
      routes: (ports) => [...created, { method: 'POST', path: '/write', policy: { access: 'public', reason: 'test' }, handle: async () => reply(201, await ports.store.insert('tag', { label: 'x' })) }],
      commands: () => [],
      tables: [{ name: 'tag', columns: [{ name: 'label', kind: 'text', initial: '' }] }],
      jobs: [],
      out: () => undefined,
    });
    expect((await handler?.(new Request('http://x/write', { method: 'POST' })))?.status).toBe(201);
    expect(events).toEqual([{ table: 'tag', id: 1, change: 'created', values: { label: 'x' }, subject: undefined }]);
  });
});
