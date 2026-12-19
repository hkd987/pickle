// Each test here pins a bug that was found and fixed; the comment names what used to happen.
import { describe, expect, test } from 'bun:test';
import type { Route } from '../src/http.ts';
import { buildApp, matchPath, reply, toJson } from '../src/http.ts';
import { ADMIT_ALL, NO_EVENTS, publishingStore } from '../src/own-ports.ts';
import { isFields } from '../src/json.ts';
import type { Adapters, DatabaseReason, LogFields, RecordChange } from '../src/ports.ts';
import { DatabaseRefused, isDatabaseRefused } from '../src/ports.ts';
import { readMoney, onlyKeys } from '../src/read.ts';
import { runMain } from '../src/main.ts';
import type { Command } from '../src/main.ts';
import { ALL } from '../src/scope.ts';
import { memoryStore } from './memory-store.ts';

interface Logged {
  readonly event: string;
  readonly fields: LogFields | undefined;
}

function notUsed(): Promise<never> {
  return Promise.reject(new Error('not used by these tests'));
}

function ports(logs: Logged[], events: string[] = [], authenticate: Adapters['auth']['authenticate'] = () => Promise.resolve(undefined)): Adapters {
  const log = (event: string, fields?: LogFields): void => {
    logs.push({ event, fields });
  };
  return {
    store: {
      transaction: notUsed,
      migrate: () => {
        events.push('migrate');
        return Promise.resolve();
      },
      close: () => {
        events.push('close');
        return Promise.resolve();
      },
    },
    auth: { authenticate },
    logger: { info: log, warn: log, error: log },
    secrets: { get: () => undefined },
    clock: { now: () => 0 },
    random: { id: () => 'req' },
    http: { listen: notUsed },
    requests: ADMIT_ALL,
    events: NO_EVENTS,
  };
}

const ROUTES: readonly Route[] = [
  { method: 'GET', path: '/items/:id', policy: { access: 'public', reason: 'test' }, handle: (r) => Promise.resolve(reply(200, r.params)) },
  { method: 'POST', path: '/echo', policy: { access: 'public', reason: 'test' }, handle: (r) => Promise.resolve(reply(200, r.body ?? null)) },
  { method: 'POST', path: '/items/:id', policy: { access: 'public', reason: 'test' }, handle: () => Promise.resolve(reply(200, null)) },
];

async function send(request: Request, p: Adapters = ports([])): Promise<{ status: number; headers: Headers; body: unknown }> {
  const response = await buildApp(() => ROUTES, p).handle(request);
  const body: unknown = await response.json();
  return { status: response.status, headers: response.headers, body };
}

describe('a "__proto__" key is a field, never the prototype', () => {
  // toJson assigned keys one by one, so "__proto__" set the prototype: onlyKeys saw no keys while
  // readMoney still found the smuggled field through the prototype chain.
  test('toJson keeps it as an own key', () => {
    const value = toJson(JSON.parse('{"__proto__":{"amount":5}}'));
    expect(Object.keys(value ?? {})).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
  });

  test('so the readers refuse it as an unknown field and see no smuggled value', () => {
    const value = toJson(JSON.parse('{"__proto__":{"amount":5}}'));
    if (!isFields(value)) {
      throw new Error('expected an object');
    }
    const problems: string[] = [];
    onlyKeys(value, ['amount'], problems);
    expect(problems).toEqual(['"__proto__" is not a field here; expected only: amount.']);
    const amountProblems: string[] = [];
    expect(readMoney(value, 'amount', amountProblems)).toBeUndefined();
  });
});

describe('a malformed path is answered by the pipeline', () => {
  // decodeURIComponent threw outside any catch, so the request got the server's default 500 with no
  // security headers and no log line.
  test.each([['/items/%'], ['/items/%E0%A4%A']])('%s is a JSON 404', async (path) => {
    expect(matchPath('/items/:id', path)).toBeUndefined();
    const result = await send(new Request(`http://localhost${path}`));
    expect(result.status).toBe(404);
    expect(result.headers.get('x-content-type-options')).toBe('nosniff');
  });

  test('anything else that throws outside a handler is a logged, generic 500', async () => {
    const logs: Logged[] = [];
    const p = ports(logs, [], () => {
      throw new Error('auth backend at /var/secret is down');
    });
    const result = await send(new Request('http://localhost/echo', { method: 'POST', body: '{}' }), p);
    expect(result.status).toBe(500);
    expect(JSON.stringify(result.body)).not.toContain('secret');
    expect(logs.find((l) => l.event === 'request-failed')?.fields).toMatchObject({ method: 'POST', path: '/echo', message: 'auth backend at /var/secret is down' });
  });
});

describe('the body limit counts bytes', () => {
  // The limit compared string length, so 400,000 three-byte characters (1.2 MB) were accepted.
  test('multi-byte text over 1 MB is refused', async () => {
    const result = await send(new Request('http://localhost/echo', { method: 'POST', body: JSON.stringify('€'.repeat(400_000)) }));
    expect(result.status).toBe(413);
  });

  test('a declared length over the limit is refused before the body is read', async () => {
    const request = new Request('http://localhost/echo', { method: 'POST', body: '{}', headers: { 'content-length': '2000000' } });
    expect((await send(request)).status).toBe(413);
  });

  test('a body that is not UTF-8 is a 400', async () => {
    const result = await send(new Request('http://localhost/echo', { method: 'POST', body: new Uint8Array([0x7b, 0xff, 0x7d]) }));
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ error: 'invalid-request', problems: ['The request is not valid UTF-8.'] });
  });

  test('a body stream that does not carry bytes is a 400', async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue('not bytes');
        controller.close();
      },
    });
    const result = await send(new Request('http://localhost/echo', { method: 'POST', body }));
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ error: 'invalid-request', problems: ['The request body could not be read.'] });
  });

  test('exactly 1,000,000 bytes is accepted', async () => {
    const text = JSON.stringify('é'.repeat(499_999));
    expect(new TextEncoder().encode(text).byteLength).toBe(1_000_000);
    expect((await send(new Request('http://localhost/echo', { method: 'POST', body: text }))).status).toBe(200);
  });
});

test('a 405 names the methods the path allows', async () => {
  // RFC 9110 requires Allow on a 405; it was missing.
  const result = await send(new Request('http://localhost/echo', { method: 'GET' }));
  expect(result.status).toBe(405);
  expect(result.headers.get('allow')).toBe('POST');
  expect((await send(new Request('http://localhost/items/1', { method: 'DELETE' }))).headers.get('allow')).toBe('GET, POST');
});

describe('runMain', () => {
  async function main(argv: readonly string[], settings: Readonly<Record<string, string>> = {}, run?: Command['run']) {
    const out: string[] = [];
    const events: string[] = [];
    const logs: Logged[] = [];
    let port: number | undefined;
    const code = await runMain({
      name: 'shop',
      version: '1',
      argv,
      settings,
      bind: () => {
        events.push('bind');
        const p = ports(logs, events);
        return Promise.resolve({
          ...p,
          http: {
            listen: (_handler, at) => {
              port = at;
              return Promise.resolve({ port: at, stop: () => Promise.resolve() });
            },
          },
        });
      },
      routes: () => [],
      commands: () => (run === undefined ? [] : [{ name: 'go', summary: 'Go', run }]),
      tables: [],
      jobs: [],
      out: (text) => out.push(text),
    });
    return { code, out: out.join(''), events, logs, port };
  }

  // Number('') is 0 and Number('0x50') is 80, so an empty setting bound a random port and hex was read.
  test('an empty PICKLE_PORT means the default port', async () => {
    expect((await main(['serve'], { PICKLE_PORT: '' })).port).toBe(8080);
  });

  test.each([[['--port', '']], [['--port', '0x50']], [['--port', '1e3']], [['--port', ' 80']], [['--port', '123456']]])('serve %p is refused', async (argv) => {
    const result = await main(['serve', ...argv]);
    expect(result.code).toBe(2);
    expect(result.events).toEqual([]);
  });

  // run bound the ports (opening the database) before checking its input, and closed the store only
  // on success, so a failing command leaked it and a throwing command rejected runMain.
  test('bad JSON is refused before anything is opened', async () => {
    const result = await main(['run', 'go', '{'], {}, () => Promise.resolve(reply(200, null)));
    expect(result.code).toBe(2);
    expect(result.events).toEqual([]);
  });

  test('an unknown command still closes the store', async () => {
    const result = await main(['run', 'nope']);
    expect(result.code).toBe(2);
    expect(result.events).toEqual(['bind', 'close']);
  });

  test('a command that throws exits 1 with a generic reply and closes the store', async () => {
    const result = await main(['run', 'go'], {}, () => Promise.reject(new Error('disk full at /var/secret')));
    expect(result.code).toBe(1);
    expect(result.out).toBe('{"error":"internal","message":"The service could not complete the request."}\n');
    expect(result.events).toEqual(['bind', 'migrate', 'close']);
    expect(result.logs).toEqual([{ event: 'command-failed', fields: { command: 'go', message: 'disk full at /var/secret' } }]);
  });
});

describe('a write the database refuses for a rule of its own table', () => {
  // A table a shape adopts keeps its own unique indexes and foreign keys, which pickle does not
  // know. A write one of them refused was a 500 "internal", logged as a failure of the service,
  // when it is the caller's request that the database will not take.
  const refusing = (reason: DatabaseReason, message: string): (() => Route[]) => () => [
    {
      method: 'POST',
      path: '/members',
      policy: { access: 'public', reason: 'a test' },
      handle: () => Promise.reject(new DatabaseRefused(reason, 'members_email_key', message)),
    },
  ];

  test.each([
    ['duplicate', 'Another record already holds a value this one must not share.'],
    ['missing-link', 'The record names a record that does not exist.'],
    ['still-linked', 'Other records still name this record.'],
    ['invalid', 'The database refused a value of the record.'],
  ] as const)('%s is a 409 that names the reason, logged as a warning with the rule', async (reason, message) => {
    const logs: Logged[] = [];
    const response = await buildApp(refusing(reason, 'duplicate key value violates unique constraint "members_email_key"'), ports(logs)).handle(
      new Request('http://pickle.test/members', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'database-refused', reason, message });
    const logged = logs.filter((l) => l.event === 'database-refused' || l.event === 'handler-failed');
    expect(logged).toEqual([
      {
        event: 'database-refused',
        fields: { requestId: 'req', route: 'POST /members', reason, rule: 'members_email_key', message: 'duplicate key value violates unique constraint "members_email_key"' },
      },
    ]);
  });

  test('an error that only looks like one by its name is still a failure of the service', async () => {
    const logs: Logged[] = [];
    const fake = Object.assign(new Error('not a refusal'), { name: 'DatabaseRefused', reason: 'anything' });
    const routes = (): Route[] => [{ method: 'POST', path: '/members', policy: { access: 'public', reason: 'a test' }, handle: () => Promise.reject(fake) }];
    const response = await buildApp(routes, ports(logs)).handle(new Request('http://pickle.test/members', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } }));
    expect(response.status).toBe(500);
    expect(isDatabaseRefused(fake)).toBe(false);
  });
});

describe('an update tells the events port what it changed', () => {
  // pickle's operations write a record whole, so an update told the events port every field of
  // the record: an audit trail of a todo moved to done showed its title written again. Now the
  // record is read first, and only the fields whose values changed are told.
  test('only the changed fields, and nothing for an update that changed none', async () => {
    const inner = memoryStore();
    await inner.migrate([{ name: 'todo', columns: [{ name: 'title', kind: 'text', initial: '' }, { name: 'status', kind: 'text', initial: 'open' }] }]);
    const heard: (readonly RecordChange[])[] = [];
    const store = publishingStore(inner, ['todo'], { committed: (changes) => Promise.resolve(void heard.push(changes)) }, { info: () => undefined, warn: () => undefined, error: () => undefined });
    const id = await store.transaction(ALL, (tx) => tx.insert('todo', { title: 'Ship', status: 'open' }));
    await store.transaction(ALL, (tx) => tx.update('todo', id, { title: 'Ship', status: 'done' }));
    await store.transaction(ALL, (tx) => tx.update('todo', id, { title: 'Ship', status: 'done' }));
    expect(heard.map((batch) => batch.map((c) => [c.change, c.values]))).toEqual([[['created', { title: 'Ship', status: 'open' }]], [['updated', { status: 'done' }]]]);
  });

  test('a service with no events port keeps its store as it was', () => {
    const inner = memoryStore();
    expect(publishingStore(inner, ['todo'], NO_EVENTS, { info: () => undefined, warn: () => undefined, error: () => undefined })).toBe(inner);
  });
});
