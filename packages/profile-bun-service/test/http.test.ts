import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Route } from '@pickle/runtime';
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
    }, 0);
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

describe('bindPorts', () => {
  test('wires settings into auth, secrets and a SQLite file, and serves a built app end to end', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'pickle-bind-'));
    dirs.push(dir);
    const ports = bindPorts({ PICKLE_DATABASE: join(dir, 'app.sqlite'), PICKLE_LOG: 'silent', PICKLE_API_TOKENS: 'alice=s3cret', API_KEY: 'k' });
    expect(ports.secrets.get('API_KEY')).toBe('k');
    expect(ports.secrets.get('PICKLE_API_TOKENS')).toBe('alice=s3cret');
    expect(ports.clock.now()).toBeGreaterThan(0);
    expect(ports.random.id()).not.toBe(ports.random.id());
    await ports.store.migrate([{ name: 'notes', columns: [{ name: 'text', kind: 'text', initial: '' }] }]);
    const routes: readonly Route[] = [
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
    const app = buildApp(routes, ports);
    const listening = await ports.http.listen((request) => app.handle(request), 0);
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
      await ports.store.close();
    }
  });
});
