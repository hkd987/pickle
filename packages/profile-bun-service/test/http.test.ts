import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Ports, Route } from '@pickle/runtime';
import { buildApp, readId, readObject, readText, reply } from '@pickle/runtime';
import { bindPorts, bunHttp } from '../src/index.ts';

const dirs: string[] = [];

afterAll(async () => {
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('bunHttp', () => {
  test('listens on a free port when given 0, serves the handler, then stops', async () => {
    const seen: string[] = [];
    const listening = await bunHttp().listen((request) => {
      seen.push(`${request.method} ${new URL(request.url).pathname}`);
      return Promise.resolve(new Response('hello', { status: 203, headers: { 'x-test': 'yes' } }));
    }, 0, {});
    expect(listening.port).toBeGreaterThan(0);
    const base = `http://127.0.0.1:${listening.port}`;
    const response = await fetch(`${base}/greet?x=1`, { method: 'POST', body: '{}' });
    expect(response.status).toBe(203);
    expect(response.headers.get('x-test')).toBe('yes');
    expect(await response.text()).toBe('hello');
    expect(seen).toEqual(['POST /greet']);
    await listening.stop();
    let refused = false;
    try {
      await fetch(`${base}/greet`);
    } catch {
      refused = true;
    }
    expect(refused).toBe(true);
  });
});

describe('bunHttp pages', () => {
  test('serves a page with its script bundled, reaches it without its slash, and leaves the rest to the handler', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-page-'));
    dirs.push(dir);
    await writeFile(join(dir, 'index.html'), '<!doctype html>\n<html><head><title>shop</title></head><body><script type="module" src="./main.ts"></script></body></html>\n');
    await writeFile(join(dir, 'main.ts'), "const greeting: string = 'drawn by the page';\ndocument.body.append(greeting);\n");
    const imported: unknown = await import(join(dir, 'index.html'));
    const page: unknown = typeof imported === 'object' && imported !== null ? Object.getOwnPropertyDescriptor(imported, 'default')?.value : undefined;
    expect(typeof page === 'object' && page !== null && 'index' in page).toBe(true);
    const listening = await bunHttp().listen(() => Promise.resolve(new Response('from the handler', { status: 404 })), 0, { '/ui/': page as { readonly index: string } });
    const base = `http://127.0.0.1:${listening.port}`;
    try {
      const html = await fetch(`${base}/ui/`);
      expect(html.status).toBe(200);
      expect(html.headers.get('content-type')).toContain('text/html');
      const text = await html.text();
      expect(text).toContain('<title>shop</title>');
      const script = /<script[^>]+src="([^"]+)"/u.exec(text)?.[1];
      expect(script).toBeDefined();
      const bundled = await (await fetch(new URL(script ?? '', `${base}/ui/`))).text();
      expect(bundled).toContain('drawn by the page');
      expect(bundled).not.toContain(': string');
      const bare = await fetch(`${base}/ui`, { redirect: 'manual' });
      expect(bare.status).toBe(308);
      expect(new URL(bare.headers.get('location') ?? '', base).pathname).toBe('/ui/');
      const other = await fetch(`${base}/notes`);
      expect(other.status).toBe(404);
      expect(await other.text()).toBe('from the handler');
    } finally {
      await listening.stop();
    }
  });
});

describe('bindPorts', () => {
  test('wires settings into auth, secrets and a SQLite file, and serves a built app end to end', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-bind-'));
    dirs.push(dir);
    const adapters = await bindPorts({ PICKLE_DATABASE: join(dir, 'app.sqlite'), PICKLE_LOG: 'silent', PICKLE_API_TOKENS: 'alice=s3cret', API_KEY: 'k' });
    expect(adapters.secrets.get('API_KEY')).toBe('k');
    expect(adapters.secrets.get('PICKLE_API_TOKENS')).toBe('alice=s3cret');
    expect(adapters.clock.now()).toBeGreaterThan(0);
    expect(adapters.random.id()).not.toBe(adapters.random.id());
    await adapters.store.migrate([{ name: 'notes', columns: [{ name: 'text', kind: 'text', initial: '' }] }]);
    const routes = (ports: Ports): readonly Route[] => [
      {
        method: 'POST',
        path: '/notes',
        policy: { access: 'authenticated' },
        handle: async (request) => {
          const problems: string[] = [];
          const text = readText(readObject(request.body, problems), 'text', problems);
          if (text === undefined) {
            return reply(400, { problems });
          }
          const id = await ports.store.insert('notes', { text });
          return reply(201, { id, by: request.principal?.subject ?? null });
        },
      },
      {
        method: 'GET',
        path: '/notes/:id',
        policy: { access: 'public', reason: 'notes are public' },
        handle: async (request) => {
          const id = readId(request.params, []);
          const row = id === undefined ? undefined : await ports.store.get('notes', id);
          return row === undefined ? reply(404, { error: 'not-found' }) : reply(200, row);
        },
      },
    ];
    const app = buildApp(routes, adapters);
    const listening = await adapters.http.listen((request) => app.handle(request), 0, {});
    const base = `http://127.0.0.1:${listening.port}`;
    try {
      const anonymous = await fetch(`${base}/notes`, { method: 'POST', body: '{"text":"hi"}' });
      expect(anonymous.status).toBe(401);
      const wrong = await fetch(`${base}/notes`, { method: 'POST', body: '{"text":"hi"}', headers: { authorization: 'Bearer nope' } });
      expect(wrong.status).toBe(401);
      const created = await fetch(`${base}/notes`, { method: 'POST', body: '{"text":"hi"}', headers: { authorization: 'Bearer s3cret' } });
      expect(created.status).toBe(201);
      const createdBody: unknown = await created.json();
      expect(createdBody).toEqual({ id: 1, by: 'alice' });
      const read = await fetch(`${base}/notes/1`);
      expect(read.status).toBe(200);
      expect(read.headers.get('x-content-type-options')).toBe('nosniff');
      const readBody: unknown = await read.json();
      expect(readBody).toEqual({ id: 1, text: 'hi' });
      expect((await fetch(`${base}/notes/2`)).status).toBe(404);
      expect((await fetch(`${base}/notes/1`, { method: 'POST' })).status).toBe(405);
    } finally {
      await listening.stop();
      await adapters.store.close();
    }
  });

  test("serves each signed-in caller only their own records of an owned table, and another's as not found", async () => {
    const adapters = await bindPorts({ PICKLE_DATABASE: ':memory:', PICKLE_LOG: 'silent', PICKLE_API_TOKENS: 'alice=tok-a,bob=tok-b' });
    await adapters.store.migrate([{ name: 'notes', owned: true, columns: [{ name: 'text', kind: 'text', initial: '' }] }]);
    const routes = (ports: Ports): readonly Route[] => [
      {
        method: 'POST',
        path: '/notes',
        policy: { access: 'authenticated' },
        handle: async (request) => reply(201, { id: await ports.store.insert('notes', { text: readText(readObject(request.body, []), 'text', []) ?? '' }) }),
      },
      { method: 'GET', path: '/notes', policy: { access: 'authenticated' }, handle: async () => reply(200, { items: await ports.store.list('notes', 100) }) },
      {
        method: 'GET',
        path: '/notes/:id',
        policy: { access: 'public', reason: 'shows that nobody signed in sees no owned record' },
        handle: async (request) => {
          const row = await ports.store.get('notes', readId(request.params, []) ?? 0);
          return row === undefined ? reply(404, { error: 'not-found' }) : reply(200, row);
        },
      },
    ];
    const app = buildApp(routes, adapters);
    const call = async (method: string, path: string, token?: string, body?: string): Promise<{ readonly status: number; readonly body: unknown }> => {
      const response = await app.handle(new Request(`http://local${path}`, { method, ...(body === undefined ? {} : { body }), headers: token === undefined ? {} : { authorization: `Bearer ${token}` } }));
      const parsed: unknown = await response.json();
      return { status: response.status, body: parsed };
    };
    try {
      expect(await call('POST', '/notes', 'tok-a', '{"text":"alice 1"}')).toEqual({ status: 201, body: { id: 1 } });
      expect(await call('POST', '/notes', 'tok-b', '{"text":"bob 1"}')).toEqual({ status: 201, body: { id: 2 } });
      expect(await call('POST', '/notes', 'tok-a', '{"text":"alice 2"}')).toEqual({ status: 201, body: { id: 3 } });
      expect(await call('GET', '/notes', 'tok-a')).toEqual({ status: 200, body: { items: [{ id: 1, text: 'alice 1' }, { id: 3, text: 'alice 2' }] } });
      expect(await call('GET', '/notes', 'tok-b')).toEqual({ status: 200, body: { items: [{ id: 2, text: 'bob 1' }] } });
      expect(await call('GET', '/notes/2', 'tok-a')).toEqual({ status: 404, body: { error: 'not-found' } });
      expect(await call('GET', '/notes/2', 'tok-b')).toEqual({ status: 200, body: { id: 2, text: 'bob 1' } });
      expect(await call('GET', '/notes/1')).toEqual({ status: 404, body: { error: 'not-found' } });
    } finally {
      await adapters.store.close();
    }
  });
});
